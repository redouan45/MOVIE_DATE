package date.redouan.movie;

import android.app.ActivityManager;
import android.app.ApplicationExitInfo;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import java.text.DateFormat;
import java.util.Date;
import java.util.List;

/**
 * Remembers why the app closed unexpectedly, for Settings on a TV: there, apps just disappear. No titles or addresses,
 * and it stays on the device.
 */
final class Ended {
    final SharedPreferences kept;
    volatile String why;

    Ended(Context c) {
        kept = c.getSharedPreferences("ended", 0);
        if (Build.VERSION.SDK_INT >= 30) ask(c);
        why = kept.getString("why", "");
        kept.edit().putBoolean("normal", false).apply();
        final Thread.UncaughtExceptionHandler real = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((t, e) -> {
            write(text(e));
            if (real != null) real.uncaughtException(t, e);
        });
    }

    /** Android knows about the endings the app can't see itself. */
    void ask(Context c) {
        ActivityManager m = (ActivityManager) c.getSystemService(Context.ACTIVITY_SERVICE);
        List<ApplicationExitInfo> all = m.getHistoricalProcessExitReasons(c.getPackageName(), 0, 1);
        if (all.isEmpty()) return;
        ApplicationExitInfo x = all.get(0);
        // In the background, Android closes any app.
        if (x.getTimestamp() <= kept.getLong("at", 0)
                || x.getImportance() > ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND_SERVICE)
            return;
        int r = x.getReason();
        String s = r == ApplicationExitInfo.REASON_LOW_MEMORY  ? "Android closed it: not enough memory"
                : r == ApplicationExitInfo.REASON_CRASH_NATIVE ? "Error in its engine or the video chip's software"
                : r == ApplicationExitInfo.REASON_ANR          ? "It stopped responding"
                : r == ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE ? "Android closed it: too busy"
                : r == ApplicationExitInfo.REASON_SIGNALED && !kept.getBoolean("normal", false)
                ? "Android closed it, maybe as memory was short"
                : null;
        if (s != null) write(s + ", signal " + x.getStatus() + ", " + x.getRss() / 1024 + " MB", x.getTimestamp());
    }
    static String text(Throwable e) {
        StringBuilder s = new StringBuilder();
        for (int n = 0; e != null && n < 3; n++, e = e.getCause()) {
            s.append(n == 0 ? "" : " < ").append(e);
            StackTraceElement[] at = e.getStackTrace();
            for (int i = 0; i < Math.min(2, at.length); i++)
                s.append(" at ").append(at[i].getClassName()).append('.').append(at[i].getMethodName());
        }
        return s.toString().replaceAll("(https?|content|file|magnet):\\S+|/\\S+/\\S*|[0-9a-fA-F]{32,}", "…");
    }
    void write(String s) { write(s, System.currentTimeMillis()); }
    void write(String s, long at) {
        if (s.length() > 600) s = s.substring(0, 600);
        why = DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.SHORT).format(new Date(at)) + ", Android "
                + Build.VERSION.RELEASE + ": " + s;
        kept.edit().putString("why", why).putLong("at", at).commit(); // now, as the app is closing
    }
    void normal() { kept.edit().putBoolean("normal", true).commit(); }
}
