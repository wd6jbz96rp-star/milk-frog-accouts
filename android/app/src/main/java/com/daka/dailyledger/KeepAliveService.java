package com.daka.dailyledger;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.provider.Settings;

/**
 * 自动记账开启时的前台保活服务。
 *
 * NotificationListenerService 与 Activity 同进程；Huawei/荣耀在用户退出/清理
 * 应用后可能直接杀掉进程，导致监听服务消失，单靠 requestRebind() 无法恢复。
 * 本服务用低优先级常驻通知保持进程，并在监听未连接时请求系统重新绑定。
 *
 * 只在自动记账开启时运行；关闭自动记账会停止服务并移除常驻通知。
 */
public class KeepAliveService extends Service {

    static final String CHANNEL_ID = "dka_automation_keepalive";
    static final int NOTIFICATION_ID = 4101;
    private static final long CHECK_INTERVAL_MS = 20000L;

    private static volatile boolean running = false;
    private Handler handler;
    private final Runnable healthCheck = new Runnable() {
        @Override
        public void run() {
            if (!NotificationCaptureStore.isEnabled(KeepAliveService.this)
                    || !hasNotificationAccess()) {
                stopSelf();
                return;
            }
            if (!LedgerNotificationListener.isConnected()) {
                ListenerBindingHelper.forceRebind(KeepAliveService.this);
            }
            if (handler != null) handler.postDelayed(this, CHECK_INTERVAL_MS);
        }
    };

    static boolean isRunning() {
        return running;
    }

    static void start(Context context) {
        try {
            if (!NotificationCaptureStore.isEnabled(context)) {
                NotificationCaptureStore.setKeepAliveStopReason(context, "capture_disabled");
                return;
            }
            Intent intent = new Intent(context, KeepAliveService.class);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent);
            } else {
                context.startService(intent);
            }
        } catch (Exception err) {
            NotificationCaptureStore.setKeepAliveError(context, "start_service: " + err.getClass().getSimpleName() + ": " + err.getMessage());
            NotificationCaptureStore.setKeepAliveStopReason(context, "start_service_failed");
        }
    }

    static void stop(Context context) {
        try {
            context.stopService(new Intent(context, KeepAliveService.class));
        } catch (Exception ignored) {
            /* ignore */
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        handler = new Handler(Looper.getMainLooper());
        createChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        try {
            startForegroundCompat();
        } catch (Exception err) {
            NotificationCaptureStore.setKeepAliveError(this, "start_foreground: " + err.getClass().getSimpleName() + ": " + err.getMessage());
            NotificationCaptureStore.setKeepAliveStopReason(this, "start_foreground_failed");
            stopSelf();
            return START_NOT_STICKY;
        }
        if (!NotificationCaptureStore.isEnabled(this)) {
            NotificationCaptureStore.setKeepAliveStopReason(this, "capture_disabled");
            stopSelf();
            return START_NOT_STICKY;
        }
        if (!hasNotificationAccess()) {
            NotificationCaptureStore.setKeepAliveStopReason(this, "no_notification_access");
            stopSelf();
            return START_NOT_STICKY;
        }
        running = true;
        NotificationCaptureStore.setKeepAliveStarted(this, System.currentTimeMillis());
        if (handler != null) {
            handler.removeCallbacks(healthCheck);
            handler.post(healthCheck);
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        if (running) NotificationCaptureStore.setKeepAliveStopReason(this, "destroyed");
        running = false;
        if (handler != null) handler.removeCallbacks(healthCheck);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void startForegroundCompat() {
        Notification notification = buildNotification();
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(NOTIFICATION_ID, notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private Notification buildNotification() {
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pending = PendingIntent.getActivity(
                this,
                0,
                open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        return new Notification.Builder(this, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.stat_notify_sync)
                .setContentTitle("每日记账自动记账运行中")
                .setContentText("正在后台监听通知；关闭自动记账可停止")
                .setContentIntent(pending)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setCategory(Notification.CATEGORY_SERVICE)
                .build();
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null) return;
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "自动记账后台服务",
                NotificationManager.IMPORTANCE_LOW);
        channel.setDescription("保持通知监听服务运行；关闭自动记账后停止");
        channel.setShowBadge(false);
        channel.setSound(null, null);
        manager.createNotificationChannel(channel);
    }

    private boolean hasNotificationAccess() {
        try {
            String flat = Settings.Secure.getString(
                    getContentResolver(),
                    "enabled_notification_listeners");
            return flat != null && flat.contains(getPackageName());
        } catch (Exception err) {
            return false;
        }
    }
}
