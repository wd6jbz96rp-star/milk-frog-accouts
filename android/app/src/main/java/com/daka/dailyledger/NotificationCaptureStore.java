package com.daka.dailyledger;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashSet;
import java.util.Iterator;
import java.util.Set;

/** 通知捕获的本地队列：只存在应用私有 SharedPreferences，不上传、不写日志。 */
final class NotificationCaptureStore {

    private static final String PREFS = "dka_notification_capture";
    private static final String KEY_ITEMS = "items";
    private static final String KEY_ENABLED = "capture_enabled";
    private static final String KEY_ALL_APPS = "capture_all_apps";
    private static final String KEY_DROPPED = "dropped";
    private static final String KEY_CONNECTED = "listener_connected";
    private static final String KEY_CONNECTED_AT = "listener_connected_at";
    private static final String KEY_SEEN = "seen";
    private static final String KEY_MATCHED = "matched";
    private static final String KEY_ENQUEUED = "enqueued";
    private static final String KEY_LAST_AT = "last_event_at";
    private static final String KEY_LAST_REASON = "last_reason";
    private static final String KEY_LOG = "notification_log";
    private static final String KEY_KEEPALIVE_STARTED_AT = "keepalive_started_at";
    private static final String KEY_KEEPALIVE_ERROR = "keepalive_error";
    private static final String KEY_KEEPALIVE_STOP_REASON = "keepalive_stop_reason";
    private static final int MAX_ITEMS = 1000;
    private static final int MAX_LOG = 200;
    private static final long RETENTION_MS = 14L * 24 * 60 * 60 * 1000;

    private NotificationCaptureStore() {}

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static synchronized boolean isEnabled(Context context) {
        return prefs(context).getBoolean(KEY_ENABLED, false);
    }

    static synchronized void setEnabled(Context context, boolean enabled) {
        prefs(context).edit().putBoolean(KEY_ENABLED, enabled).apply();
    }

    static synchronized boolean isExtended(Context context) {
        return prefs(context).getBoolean(KEY_ALL_APPS, false);
    }

    static synchronized void setExtended(Context context, boolean enabled) {
        prefs(context).edit().putBoolean(KEY_ALL_APPS, enabled).apply();
    }

    static synchronized boolean enqueue(Context context, JSONObject item) {
        if (!isEnabled(context) || item == null) return false;
        try {
            JSONArray current = read(context);
            JSONArray next = new JSONArray();
            String id = item.optString("id", "");
            long now = System.currentTimeMillis();
            for (int i = 0; i < current.length(); i += 1) {
                JSONObject existing = current.optJSONObject(i);
                if (existing == null) continue;
                if (id.equals(existing.optString("id", ""))) continue;
                if (now - existing.optLong("postedAt", 0) > RETENTION_MS) {
                    bumpDropped(context, 1);
                    continue;
                }
                next.put(existing);
            }
            next.put(item);
            int overflow = next.length() - MAX_ITEMS;
            if (overflow > 0) {
                JSONArray trimmed = new JSONArray();
                for (int i = overflow; i < next.length(); i += 1) {
                    JSONObject kept = next.optJSONObject(i);
                    if (kept != null) trimmed.put(kept);
                }
                next = trimmed;
                bumpDropped(context, overflow);
            }
            prefs(context).edit().putString(KEY_ITEMS, next.toString()).apply();
            return true;
        } catch (Exception ignored) {
            /* 队列损坏时丢弃本条，不记录通知内容 */
            return false;
        }
    }

    static synchronized void appendLog(Context context, JSONObject item) {
        if (item == null) return;
        try {
            JSONArray current = readLog(context);
            int start = Math.max(0, current.length() + 1 - MAX_LOG);
            JSONArray next = new JSONArray();
            for (int i = start; i < current.length(); i += 1) {
                JSONObject existing = current.optJSONObject(i);
                if (existing != null) next.put(existing);
            }
            next.put(item);
            prefs(context).edit().putString(KEY_LOG, next.toString()).apply();
        } catch (Exception ignored) {
            /* 日志写失败不影响通知处理 */
        }
    }

    static synchronized String pullLog(Context context) {
        try {
            return readLog(context).toString();
        } catch (Exception err) {
            return "[]";
        }
    }

    static synchronized void clearLog(Context context) {
        prefs(context).edit().remove(KEY_LOG).apply();
    }

    static synchronized int logCount(Context context) {
        return readLog(context).length();
    }

    static synchronized void setKeepAliveStarted(Context context, long startedAt) {
        prefs(context).edit()
                .putLong(KEY_KEEPALIVE_STARTED_AT, startedAt)
                .remove(KEY_KEEPALIVE_ERROR)
                .remove(KEY_KEEPALIVE_STOP_REASON)
                .apply();
    }

    static synchronized void setKeepAliveError(Context context, String error) {
        prefs(context).edit().putString(KEY_KEEPALIVE_ERROR, error == null ? "" : error).apply();
    }

    static synchronized void setKeepAliveStopReason(Context context, String reason) {
        prefs(context).edit()
                .putString(KEY_KEEPALIVE_STOP_REASON, reason == null ? "" : reason)
                .apply();
    }

    static synchronized long keepAliveStartedAt(Context context) {
        return prefs(context).getLong(KEY_KEEPALIVE_STARTED_AT, 0);
    }

    static synchronized String keepAliveError(Context context) {
        return prefs(context).getString(KEY_KEEPALIVE_ERROR, "");
    }

    static synchronized String keepAliveStopReason(Context context) {
        return prefs(context).getString(KEY_KEEPALIVE_STOP_REASON, "");
    }

    static synchronized void setConnected(Context context, boolean connected) {
        SharedPreferences.Editor editor = prefs(context).edit()
                .putBoolean(KEY_CONNECTED, connected);
        if (connected) editor.putLong(KEY_CONNECTED_AT, System.currentTimeMillis());
        editor.apply();
    }

    static synchronized void noteEvent(Context context, String reason, boolean matched, boolean enqueued) {
        SharedPreferences store = prefs(context);
        SharedPreferences.Editor editor = store.edit();
        editor.putInt(KEY_SEEN, store.getInt(KEY_SEEN, 0) + 1);
        if (matched) editor.putInt(KEY_MATCHED, store.getInt(KEY_MATCHED, 0) + 1);
        if (enqueued) editor.putInt(KEY_ENQUEUED, store.getInt(KEY_ENQUEUED, 0) + 1);
        editor.putLong(KEY_LAST_AT, System.currentTimeMillis());
        editor.putString(KEY_LAST_REASON, reason == null ? "" : reason);
        editor.apply();
    }

    static synchronized void resetDiagnostics(Context context) {
        prefs(context).edit()
                .remove(KEY_SEEN)
                .remove(KEY_MATCHED)
                .remove(KEY_ENQUEUED)
                .remove(KEY_LAST_AT)
                .remove(KEY_LAST_REASON)
                .apply();
    }

    static synchronized String pull(Context context) {
        try {
            JSONArray items = read(context);
            JSONArray pruned = new JSONArray();
            long now = System.currentTimeMillis();
            int dropped = 0;
            for (int i = 0; i < items.length(); i += 1) {
                JSONObject item = items.optJSONObject(i);
                if (item == null) continue;
                if (now - item.optLong("postedAt", 0) > RETENTION_MS) {
                    dropped += 1;
                    continue;
                }
                pruned.put(item);
            }
            if (dropped > 0) {
                prefs(context).edit().putString(KEY_ITEMS, pruned.toString()).apply();
                bumpDropped(context, dropped);
            }
            JSONObject result = new JSONObject();
            result.put("items", pruned);
            result.put("dropped", prefs(context).getInt(KEY_DROPPED, 0));
            return result.toString();
        } catch (Exception err) {
            return "{\"items\":[],\"dropped\":0}";
        }
    }

    static synchronized void ack(Context context, Set<String> ids) {
        if (ids == null || ids.isEmpty()) return;
        try {
            JSONArray current = read(context);
            JSONArray next = new JSONArray();
            for (int i = 0; i < current.length(); i += 1) {
                JSONObject item = current.optJSONObject(i);
                if (item == null) continue;
                if (ids.contains(item.optString("id", ""))) continue;
                next.put(item);
            }
            prefs(context).edit().putString(KEY_ITEMS, next.toString()).apply();
        } catch (Exception ignored) {
            /* 下次拉取时由 JS 去重兜底 */
        }
    }

    static synchronized void clear(Context context) {
        prefs(context).edit().remove(KEY_ITEMS).remove(KEY_DROPPED).apply();
    }

    static synchronized String status(Context context) {
        try {
            JSONObject out = new JSONObject();
            out.put("enabled", isEnabled(context));
            out.put("extended", isExtended(context));
            out.put("count", read(context).length());
            out.put("dropped", prefs(context).getInt(KEY_DROPPED, 0));
            out.put("connected", prefs(context).getBoolean(KEY_CONNECTED, false));
            out.put("connectedAt", prefs(context).getLong(KEY_CONNECTED_AT, 0));
            out.put("seen", prefs(context).getInt(KEY_SEEN, 0));
            out.put("matched", prefs(context).getInt(KEY_MATCHED, 0));
            out.put("enqueued", prefs(context).getInt(KEY_ENQUEUED, 0));
            out.put("lastAt", prefs(context).getLong(KEY_LAST_AT, 0));
            out.put("lastReason", prefs(context).getString(KEY_LAST_REASON, ""));
            out.put("logCount", readLog(context).length());
            out.put("keepAliveStartedAt", prefs(context).getLong(KEY_KEEPALIVE_STARTED_AT, 0));
            out.put("keepAliveError", prefs(context).getString(KEY_KEEPALIVE_ERROR, ""));
            out.put("keepAliveStopReason", prefs(context).getString(KEY_KEEPALIVE_STOP_REASON, ""));
            return out.toString();
        } catch (Exception err) {
            return "{\"enabled\":false,\"extended\":false,\"count\":0,\"dropped\":0}";
        }
    }

    static synchronized int count(Context context) {
        return read(context).length();
    }

    private static JSONArray read(Context context) {
        try {
            String raw = prefs(context).getString(KEY_ITEMS, "[]");
            return new JSONArray(raw == null ? "[]" : raw);
        } catch (Exception err) {
            return new JSONArray();
        }
    }

    private static JSONArray readLog(Context context) {
        try {
            String raw = prefs(context).getString(KEY_LOG, "[]");
            return new JSONArray(raw == null ? "[]" : raw);
        } catch (Exception err) {
            return new JSONArray();
        }
    }

    private static void bumpDropped(Context context, int count) {
        if (count <= 0) return;
        int current = prefs(context).getInt(KEY_DROPPED, 0);
        prefs(context).edit().putInt(KEY_DROPPED, current + count).apply();
    }
}
