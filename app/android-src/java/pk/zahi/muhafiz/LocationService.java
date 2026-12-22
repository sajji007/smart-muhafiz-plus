package pk.zahi.muhafiz;

import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.SystemClock;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/** Sends location only while a share, journey or SOS is on. A notification is always visible. The server's "stop" ends it at once. */
public class LocationService extends Service implements LocationListener {
    private HandlerThread thread; private Handler work; private LocationManager lm; private int interval = 60, badTries = 0; private Location best; private long lastSent = 0; private final List<JSONObject> queue = new ArrayList<>();

    static void start(Context c) { if (!Phone.canLocate(c)) return; Vault.plain(c).edit().putBoolean("sharing", true).apply(); try { Intent i = new Intent(c, LocationService.class); if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i); } catch (Exception e) { /* Android did not allow a start from the background: continues when the app is opened */ } }
    static void stop(Context c) { Vault.plain(c).edit().putBoolean("sharing", false).apply(); c.stopService(new Intent(c, LocationService.class)); }
    static List<String> providers(LocationManager m) { List<String> l = new ArrayList<>(); List<String> all = m.getAllProviders(); if (Build.VERSION.SDK_INT >= 31 && all.contains(LocationManager.FUSED_PROVIDER)) l.add(LocationManager.FUSED_PROVIDER); else { if (all.contains(LocationManager.GPS_PROVIDER)) l.add(LocationManager.GPS_PROVIDER); if (all.contains(LocationManager.NETWORK_PROVIDER)) l.add(LocationManager.NETWORK_PROVIDER); } return l; }
    /** Real time of the fix, not affected by a GPS chip with a wrong date. */
    static long time(Location l) { return System.currentTimeMillis() - (SystemClock.elapsedRealtimeNanos() - l.getElapsedRealtimeNanos()) / 1000000L; }

    @Override public IBinder onBind(Intent i) { return null; }
    @Override public void onCreate() { super.onCreate(); lm = (LocationManager) getSystemService(LOCATION_SERVICE); thread = new HandlerThread("muhafiz"); thread.start(); work = new Handler(thread.getLooper()); }
    @Override public int onStartCommand(Intent i, int flags, int id) {
        try {
            boolean u = Alerts.urdu(this); android.app.Notification n = Alerts.builder(this, Alerts.SHARING).setOngoing(true).setContentTitle(u ? "لوکیشن شیئرنگ آن ہے" : "Location sharing is on").setContentText(u ? "بند کرنے یا دیکھنے کے لیے دبائیں" : "Tap to see who can see it, or to stop").build();
            if (Build.VERSION.SDK_INT >= 29) startForeground(42, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION); else startForeground(42, n);
        } catch (Exception e) { stopSelf(); return START_NOT_STICKY; }
        work.post(() -> { listen(); work.removeCallbacks(beat); beat.run(); }); return START_STICKY;
    }
    private void listen() { try { lm.removeUpdates(this); for (String p : providers(lm)) lm.requestLocationUpdates(p, Math.max(10, interval / 2) * 1000L, 0f, this, thread.getLooper()); } catch (SecurityException | IllegalArgumentException e) { /* permission taken away: the status below tells the family */ } }
    @Override public void onLocationChanged(Location l) { if (best == null || l.getAccuracy() <= best.getAccuracy() || time(l) - time(best) > interval * 500L) best = l; if (SystemClock.elapsedRealtime() - lastSent > interval * 1000L) { work.removeCallbacks(beat); beat.run(); } }
    @Override public void onStatusChanged(String p, int s, Bundle b) { }
    @Override public void onProviderEnabled(String p) { }
    @Override public void onProviderDisabled(String p) { }

    private final Runnable beat = new Runnable() { @Override public void run() {
        lastSent = SystemClock.elapsedRealtime(); boolean done = false;
        try {
            if (best != null) { Integer b = Phone.battery(LocationService.this); JSONObject p = new JSONObject().put("lat", best.getLatitude()).put("lng", best.getLongitude()).put("acc", best.hasAccuracy() ? best.getAccuracy() : 500).put("ts", time(best)); if (b != null) p.put("battery", b); queue.add(p); best = null; while (queue.size() > 50) queue.remove(0); }
            JSONObject body = new JSONObject().put("points", new JSONArray(queue)); String id = Vault.plain(LocationService.this).getString("deviceId", null); if (id != null) body.put("device", Phone.info(LocationService.this).put("id", id));
            JSONObject r = Api.call(LocationService.this, "POST", "/location", body); queue.clear(); badTries = 0; done = r.optBoolean("stop"); int next = Math.max(15, Math.min(900, r.optInt("interval_s", 60))); if (next != interval) { interval = next; listen(); }
            if (!done) Alerts.collect(LocationService.this);
        } catch (Api.SignedOut e) { done = true; } catch (Exception e) { badTries++; }
        if (done) { stop(LocationService.this); return; } work.removeCallbacks(this); work.postDelayed(this, interval * 1000L * Math.min(5, 1 + badTries / 3)); // slower while there is no internet, to save battery
    } };
    @Override public void onDestroy() { try { lm.removeUpdates(this); } catch (Exception e) { /* already removed */ } work.removeCallbacksAndMessages(null); thread.quitSafely(); super.onDestroy(); }
}
