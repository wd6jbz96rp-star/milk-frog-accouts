package com.daka.dailyledger;

import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.provider.Settings;
import android.service.notification.NotificationListenerService;

/** 确保通知监听组件启用，并尝试让系统重新绑定；只操作本应用自己的组件。 */
final class ListenerBindingHelper {

    private static final String PREFS = "dka_listener_binding";
    private static final String KEY_LAST_CHECK_AT = "last_check_at";
    private static final String KEY_LAST_AT = "last_rebind_at";
    private static final String KEY_LAST_ERROR = "last_rebind_error";
    private static long lastRequestAt = 0;

    private ListenerBindingHelper() {}

    private static ComponentName component(Context context) {
        return new ComponentName(context, LedgerNotificationListener.class);
    }

    static boolean isComponentEnabled(Context context) {
        try {
            int state = context.getPackageManager().getComponentEnabledSetting(component(context));
            return state == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT
                    || state == PackageManager.COMPONENT_ENABLED_STATE_ENABLED;
        } catch (Exception err) {
            return true;
        }
    }

    static boolean hasNotificationAccess(Context context) {
        try {
            String flat = Settings.Secure.getString(
                    context.getContentResolver(),
                    "enabled_notification_listeners");
            return flat != null && flat.contains(context.getPackageName());
        } catch (Exception err) {
            return false;
        }
    }

    static void ensureAndRebind(Context context) {
        recordCheck(context);
        try {
            ensureComponent(context);
            if (!LedgerNotificationListener.isConnected()) {
                requestRebind(context, false);
            }
        } catch (Exception err) {
            recordError(context, err);
        }
    }

    /**
     * 强制重绑：用于用户明确点击「重新绑定监听」，或保活服务发现服务未连接。
     * 已连接时调用可能造成短暂断开，UI 会二次确认。
     */
    static void forceRebind(Context context) {
        recordCheck(context);
        try {
            ensureComponent(context);
            requestRebind(context, true);
        } catch (Exception err) {
            recordError(context, err);
        }
    }

    private static void ensureComponent(Context context) {
        if (!isComponentEnabled(context)) {
            context.getPackageManager().setComponentEnabledSetting(
                    component(context),
                    PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
                    PackageManager.DONT_KILL_APP);
        }
    }

    private static void requestRebind(Context context, boolean force) {
        long now = System.currentTimeMillis();
        if (!force && now - lastRequestAt < 2000) return;
        lastRequestAt = now;
        SharedPreferences.Editor editor = context
                .getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit();
        try {
            NotificationListenerService.requestRebind(component(context));
            editor.putLong(KEY_LAST_AT, now);
            editor.putString(KEY_LAST_ERROR, "");
        } catch (Exception err) {
            editor.putString(KEY_LAST_ERROR, err.getClass().getSimpleName() + ": " + err.getMessage());
        }
        editor.apply();
    }

    private static void recordCheck(Context context) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit()
                .putLong(KEY_LAST_CHECK_AT, System.currentTimeMillis())
                .apply();
    }

    private static void recordError(Context context, Exception err) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_LAST_ERROR, err.getClass().getSimpleName() + ": " + err.getMessage())
                .apply();
    }

    static long lastRebindAt(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getLong(KEY_LAST_AT, 0);
    }

    static long lastCheckAt(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getLong(KEY_LAST_CHECK_AT, 0);
    }

    static String lastRebindError(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_LAST_ERROR, "");
    }
}
