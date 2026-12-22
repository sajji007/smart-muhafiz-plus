package pk.zahi.muhafiz;

import android.Manifest;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.os.BatteryManager;
import android.os.Build;
import android.os.PowerManager;
import org.json.JSONObject;

/** Reads only what the "This phone" page shows: battery, permissions, network. */
final class Phone {
    static boolean has(Context c, String p) { return c.checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED; }
    static boolean canLocate(Context c) { return has(c, Manifest.permission.ACCESS_FINE_LOCATION) || has(c, Manifest.permission.ACCESS_COARSE_LOCATION); }
    static String locPerm(Context c) {
        if (!canLocate(c)) return Vault.plain(c).getBoolean("asked", false) ? "denied" : "unknown";
        return Build.VERSION.SDK_INT < 29 || has(c, Manifest.permission.ACCESS_BACKGROUND_LOCATION) ? "always" : "in_use";
    }
    static boolean locationOn(Context c) { LocationManager m = (LocationManager) c.getSystemService(Context.LOCATION_SERVICE); return m != null && (Build.VERSION.SDK_INT >= 28 ? m.isLocationEnabled() : m.isProviderEnabled(LocationManager.GPS_PROVIDER) || m.isProviderEnabled(LocationManager.NETWORK_PROVIDER)); }
    static boolean canNotify(Context c) { NotificationManager m = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE); return m != null && m.areNotificationsEnabled(); }
    static Integer battery(Context c) { Intent i = c.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED)); if (i == null) return null; int l = i.getIntExtra(BatteryManager.EXTRA_LEVEL, -1), s = i.getIntExtra(BatteryManager.EXTRA_SCALE, 100); return l < 0 || s <= 0 ? null : Math.round(100f * l / s); }
    static String network(Context c) {
        ConnectivityManager m = (ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE); NetworkCapabilities n = m == null ? null : m.getNetworkCapabilities(m.getActiveNetwork());
        return n == null ? "none" : n.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ? "wifi" : n.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) ? "mobile" : "online";
    }
    static boolean batteryOk(Context c) { PowerManager p = (PowerManager) c.getSystemService(Context.POWER_SERVICE); return p != null && p.isIgnoringBatteryOptimizations(c.getPackageName()); }
    static JSONObject info(Context c) throws Exception {
        JSONObject o = new JSONObject(); Integer b = battery(c);
        o.put("platform", "android").put("model", Build.MANUFACTURER + " " + Build.MODEL).put("battery", b == null ? JSONObject.NULL : b).put("loc_perm", locPerm(c)).put("loc_service", locationOn(c)).put("notif_perm", canNotify(c)).put("network", network(c));
        return o;
    }
}
