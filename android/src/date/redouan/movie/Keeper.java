package date.redouan.movie;

import android.app.*;
import android.content.*;
import android.net.wifi.WifiManager;
import android.os.*;
import java.io.*;
import java.net.*;
import org.json.*;

/** Keeps downloads for later running while another app is open, with a notification showing how far they are. */
public class Keeper extends Service {
    static final String CH = "downloads";
    volatile boolean on; PowerManager.WakeLock wake; WifiManager.WifiLock wifi;

    static void start(Context c) {
        Intent i = new Intent(c, Keeper.class);
        try { if (Build.VERSION.SDK_INT >= 26) Context.class.getMethod("startForegroundService", Intent.class).invoke(c, i); else c.startService(i); } catch (Exception e) { System.err.println("Keeper: " + e); }
    }
    @Override public IBinder onBind(Intent i) { return null; }
    @Override public int onStartCommand(Intent i, int flags, int id) {
        try { startForeground(1, note("Downloading for later", -1)); } catch (RuntimeException e) { System.err.println("Keeper: " + e); stopSelf(); return START_NOT_STICKY; }
        if (on) return START_NOT_STICKY; on = true;
        wake = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "moviedate:downloads"); wake.acquire(8 * 3600 * 1000L);
        WifiManager w = (WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE); if (w != null) { wifi = w.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "moviedate:downloads"); wifi.acquire(); }
        new Thread(new Runnable() { public void run() { watch(); } }).start();
        return START_NOT_STICKY;
    }
    void watch() {
        NotificationManager m = (NotificationManager) getSystemService(NOTIFICATION_SERVICE); int bad = 0;
        while (on) {
            try {
                HttpURLConnection h = (HttpURLConnection) new URL(MainActivity.HOME + "ready").openConnection(java.net.Proxy.NO_PROXY); h.setConnectTimeout(3000); h.setReadTimeout(5000);
                BufferedReader r = new BufferedReader(new InputStreamReader(h.getInputStream(), "UTF-8")); StringBuilder b = new StringBuilder(); String l; while ((l = r.readLine()) != null) b.append(l); r.close();
                JSONArray a = new JSONObject(b.toString()).getJSONArray("list"); double got = 0; int n = 0;
                for (int i = 0; i < a.length(); i++) { double g = a.getJSONObject(i).getDouble("got"); got += g; if (g < 1) n++; }
                if (!on) return;
                if (n == 0) { m.notify(2, note("Your movies are ready", 100)); stopSelf(); return; }
                m.notify(1, note("Downloading for later", (int) (100 * got / a.length()))); bad = 0;
            } catch (Exception e) { if (++bad > 6) { stopSelf(); return; } }
            SystemClock.sleep(5000);
        }
    }
    Notification note(String title, int pct) {
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder b = new Notification.Builder(this);
        if (Build.VERSION.SDK_INT >= 26) try { // newer than the toolkit this is built with, so reached by name
            Class<?> c = Class.forName("android.app.NotificationChannel"); Object ch = c.getConstructor(String.class, CharSequence.class, int.class).newInstance(CH, "Downloads", 2);
            NotificationManager.class.getMethod("createNotificationChannel", c).invoke(getSystemService(NOTIFICATION_SERVICE), ch);
            b = Notification.Builder.class.getConstructor(Context.class, String.class).newInstance(this, CH);
        } catch (Exception e) { System.err.println("Channel: " + e); }
        b.setSmallIcon(pct == 100 ? android.R.drawable.stat_sys_download_done : android.R.drawable.stat_sys_download).setContentTitle(title).setContentIntent(open).setOngoing(pct != 100).setAutoCancel(pct == 100).setOnlyAlertOnce(true).setColor(0xff8f1628);
        if (pct >= 0 && pct < 100) b.setProgress(100, pct, false).setContentText(pct + "%");
        return b.build();
    }
    @Override public void onDestroy() { on = false; stopForeground(true); if (wake != null && wake.isHeld()) wake.release(); if (wifi != null && wifi.isHeld()) wifi.release(); super.onDestroy(); }
}
