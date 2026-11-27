package com.daka.dailyledger;

import android.app.Notification;
import android.os.Bundle;
import android.os.Parcelable;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import org.json.JSONObject;

import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

/** 只读取用户授权后的通知；不联网、不写日志、不保存无关通知。 */
public class LedgerNotificationListener extends NotificationListenerService {

    private static volatile boolean connected = false;

    static boolean isConnected() {
        return connected;
    }

    private static final Set<String> KNOWN_PACKAGES = new HashSet<>(Arrays.asList(
            "com.tencent.mm",
            "com.eg.android.AlipayGphone",
            "com.unionpay",
            "com.icbc",
            "com.chinamworld.main",
            "com.chinamworld.bocmbci",
            "com.android.bankabc",
            "com.bankcomm.Bankcomm",
            "com.cmbchina.ccd.pluto.cmbActivity",
            "cn.com.cmbc.newmbank",
            "cn.com.spdb.mobilebank.per",
            "com.ecitic.bank.mobile",
            "com.cebbank.mobile.cemb",
            "com.pingan.paces.ccms",
            "com.yitong.mbank.psbc",
            "com.cgbchina.xpt"
    ));

    private static final Map<String, String> APP_NAMES = new HashMap<>();

    static {
        APP_NAMES.put("com.tencent.mm", "微信");
        APP_NAMES.put("com.eg.android.AlipayGphone", "支付宝");
        APP_NAMES.put("com.unionpay", "云闪付");
        APP_NAMES.put("com.icbc", "工商银行");
        APP_NAMES.put("com.chinamworld.main", "建设银行");
        APP_NAMES.put("com.chinamworld.bocmbci", "中国银行");
        APP_NAMES.put("com.android.bankabc", "农业银行");
        APP_NAMES.put("com.bankcomm.Bankcomm", "交通银行");
        APP_NAMES.put("com.cmbchina.ccd.pluto.cmbActivity", "招商银行");
        APP_NAMES.put("cn.com.cmbc.newmbank", "民生银行");
        APP_NAMES.put("cn.com.spdb.mobilebank.per", "浦发银行");
        APP_NAMES.put("com.ecitic.bank.mobile", "中信银行");
        APP_NAMES.put("com.cebbank.mobile.cemb", "光大银行");
        APP_NAMES.put("com.pingan.paces.ccms", "平安银行");
        APP_NAMES.put("com.yitong.mbank.psbc", "邮储银行");
        APP_NAMES.put("com.cgbchina.xpt", "广发银行");
    }

    private static final String[] PAYMENT_WORDS = {
            "支付", "付款", "消费", "支出", "扣款", "收款", "到账", "入账",
            "退款", "转账", "还款", "提现", "充值", "缴费"
    };

    private static final String[] IGNORE_WORDS = {"验证码", "动态码", "校验码", "短信密码"};

    @Override
    public void onListenerConnected() {
        super.onListenerConnected();
        connected = true;
        NotificationCaptureStore.setConnected(this, true);
    }

    @Override
    public void onListenerDisconnected() {
        connected = false;
        NotificationCaptureStore.setConnected(this, false);
        super.onListenerDisconnected();
    }

    @Override
    public void onDestroy() {
        connected = false;
        NotificationCaptureStore.setConnected(this, false);
        super.onDestroy();
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        connected = true;
        String reason = "error";
        boolean matched = false;
        boolean enqueued = false;
        boolean captureEnabled = NotificationCaptureStore.isEnabled(this);
        String pkg = "";
        String appName = "其他应用";
        String title = "";
        String text = "";
        String key = "";
        long postedAt = System.currentTimeMillis();
        try {
            if (sbn == null) {
                reason = "null_notification";
                return;
            }
            pkg = sbn.getPackageName() == null ? "" : sbn.getPackageName();
            if (pkg.isEmpty()) {
                reason = "no_package";
                return;
            }
            if (pkg.equals(getPackageName())) {
                reason = "own_app";
                return;
            }
            appName = APP_NAMES.containsKey(pkg) ? APP_NAMES.get(pkg) : "其他应用";
            postedAt = sbn.getPostTime();
            key = sbn.getKey() == null ? ("key-" + postedAt) : sbn.getKey();
            Notification notification = sbn.getNotification();
            if (notification == null) {
                reason = "no_notification";
                return;
            }
            Bundle extras = notification.extras;
            if (extras == null) {
                reason = "no_extras";
                return;
            }
            title = asText(extras.getCharSequence(Notification.EXTRA_TITLE));
            StringBuilder builder = new StringBuilder();
            append(builder, extras.getCharSequence(Notification.EXTRA_TEXT));
            append(builder, extras.getCharSequence(Notification.EXTRA_BIG_TEXT));
            append(builder, extras.getCharSequence(Notification.EXTRA_SUB_TEXT));
            append(builder, extras.getCharSequence(Notification.EXTRA_SUMMARY_TEXT));
            append(builder, extras.getCharSequence(Notification.EXTRA_INFO_TEXT));
            CharSequence[] lines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES);
            if (lines != null) {
                for (CharSequence line : lines) append(builder, line);
            }
            appendMessages(builder, extras.getParcelableArray(Notification.EXTRA_MESSAGES));
            appendMessages(builder, extras.getParcelableArray(Notification.EXTRA_HISTORIC_MESSAGES));
            text = builder.toString().trim();
            String combined = (title + " " + text).trim();
            if (combined.isEmpty()) {
                reason = "empty_content";
                return;
            }
            if (!captureEnabled) {
                reason = "capture_disabled";
                return;
            }
            boolean known = KNOWN_PACKAGES.contains(pkg);
            if (!known && !NotificationCaptureStore.isExtended(this)) {
                reason = "unknown_app";
                return;
            }
            for (String word : IGNORE_WORDS) {
                if (combined.contains(word)) {
                    reason = "ignored_word";
                    return;
                }
            }
            if (!hasPaymentWord(combined)) {
                reason = "no_payment_word";
                return;
            }
            if (!hasAmount(combined)) {
                reason = "no_amount";
                return;
            }
            matched = true;

            JSONObject item = new JSONObject();
            String id = pkg + "|" + sbn.getPostTime() + "|" + Integer.toHexString(key.hashCode());
            item.put("id", id);
            item.put("packageName", pkg);
            item.put("appName", appName);
            item.put("title", truncate(title, 100));
            item.put("text", truncate(text, 500));
            item.put("postedAt", sbn.getPostTime());
            item.put("key", truncate(key, 200));
            item.put("channelId", truncate(notification.getChannelId(), 100));
            item.put("groupSummary", (notification.flags & Notification.FLAG_GROUP_SUMMARY) != 0);
            enqueued = NotificationCaptureStore.enqueue(this, item);
            reason = enqueued ? "queued" : "queue_failed";
        } catch (Exception ignored) {
            reason = "error";
        } finally {
            NotificationCaptureStore.noteEvent(this, reason, matched, enqueued);
            try {
                JSONObject log = new JSONObject();
                log.put("id", pkg + "|" + postedAt + "|" + Integer.toHexString(key.hashCode()));
                log.put("packageName", pkg);
                log.put("appName", appName);
                log.put("title", truncate(title, 100));
                log.put("text", truncate(text, 500));
                log.put("postedAt", postedAt);
                log.put("reason", reason);
                log.put("matched", matched);
                log.put("enqueued", enqueued);
                log.put("captureEnabled", captureEnabled);
                NotificationCaptureStore.appendLog(this, log);
            } catch (Exception ignored) {
                /* 日志失败不影响通知 */
            }
        }
    }

    private static void appendMessages(StringBuilder builder, Parcelable[] messages) {
        if (messages == null) return;
        for (Parcelable parcelable : messages) {
            if (!(parcelable instanceof Bundle)) continue;
            Bundle message = (Bundle) parcelable;
            CharSequence sender = message.getCharSequence("sender");
            CharSequence text = message.getCharSequence("text");
            if (sender != null && text != null) {
                append(builder, sender.toString() + ": " + text.toString());
            } else {
                append(builder, text);
            }
        }
    }

    private static void append(StringBuilder builder, CharSequence value) {
        if (value == null) return;
        String text = value.toString().trim();
        if (text.isEmpty()) return;
        if (builder.indexOf(text) != -1) return;
        if (builder.length() > 0) builder.append(' ');
        builder.append(text);
    }

    private static String asText(CharSequence value) {
        return value == null ? "" : value.toString().trim();
    }

    private static boolean hasPaymentWord(String text) {
        for (String word : PAYMENT_WORDS) {
            if (text.contains(word)) return true;
        }
        return false;
    }

    private static boolean hasAmount(String text) {
        // 至少出现一个带货币符号、元/块或小数点的金额，避免把尾号/日期误判为交易
        return text.matches("(?s).*?(?:¥|￥|RMB|CNY|人民币|\\d[\\d,]*\\.\\d{1,2}|\\d[\\d,]*\\s*元|\\d[\\d,]*\\s*块).*");
    }

    private static String truncate(String value, int max) {
        if (value == null) return "";
        return value.length() > max ? value.substring(0, max) : value;
    }
}
