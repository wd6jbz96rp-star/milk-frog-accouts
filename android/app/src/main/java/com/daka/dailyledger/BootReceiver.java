package com.daka.dailyledger;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * 开机和 APK 覆盖升级后，系统可能不会立刻恢复通知监听。
 * 这里做一次组件检查、重绑，并在自动记账开启时恢复前台保活服务。
 */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (!Intent.ACTION_BOOT_COMPLETED.equals(action)
                && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            return;
        }
        try {
            if (!ListenerBindingHelper.hasNotificationAccess(context)) return;
            ListenerBindingHelper.ensureAndRebind(context);
            if (NotificationCaptureStore.isEnabled(context)) {
                KeepAliveService.start(context);
            }
        } catch (Exception ignored) {
            /* 开机广播失败不影响系统正常通知 */
        }
    }
}
