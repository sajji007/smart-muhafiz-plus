package pk.zahi.muhafiz;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.firebase.messaging.FirebaseMessaging;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;

/** Bridge between the app's pages and the phone. */
@CapacitorPlugin(name = "Muhafiz", permissions = {
    @Permission(alias = "location", strings = { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }),
    @Permission(alias = "background", strings = { Manifest.permission.ACCESS_BACKGROUND_LOCATION }),
    @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS }) })
public class MuhafizPlugin extends Plugin {
    @PluginMethod public void info(PluginCall call) { try { JSObject o = JSObject.fromJSONObject(Phone.info(getContext())); o.put("battery_ok", Phone.batteryOk(getContext())); call.resolve(o); } catch (Exception e) { call.reject("info"); } }
    @PluginMethod public void secureGet(PluginCall call) { JSObject o = new JSObject(); o.put("value", Vault.get(getContext(), "js." + call.getString("key"))); call.resolve(o); }
    @PluginMethod public void secureSet(PluginCall call) { try { Vault.set(getContext(), "js." + call.getString("key"), call.getString("value")); call.resolve(); } catch (Exception e) { call.reject("secure"); } }
    @PluginMethod public void secureRemove(PluginCall call) { try { Vault.set(getContext(), "js." + call.getString("key"), null); } catch (Exception e) { /* nothing stored */ } call.resolve(); }
    @PluginMethod public void configure(PluginCall call) {
        Context c = getContext(); String old = Vault.plain(c).getString("lang", ""), lang = call.getString("lang", "ur"); Vault.plain(c).edit().putString("base", call.getString("base")).putString("lang", lang).putString("deviceId", call.getString("device")).apply();
        try { Vault.set(c, "device", call.getString("token")); } catch (Exception e) { call.reject("secure"); return; } if (!old.equals(lang)) Alerts.channels(c); AlertJob.plan(c, true); call.resolve();
    }
    @PluginMethod public void signOut(PluginCall call) { Context c = getContext(); LocationService.stop(c); AlertJob.plan(c, false); try { Vault.set(c, "device", null); } catch (Exception e) { /* nothing stored */ } call.resolve(); }
    @PluginMethod public void start(PluginCall call) { LocationService.start(getContext()); call.resolve(); }
    @PluginMethod public void stop(PluginCall call) { LocationService.stop(getContext()); call.resolve(); }
    @PluginMethod public void sosMode(PluginCall call) { if (Boolean.TRUE.equals(call.getBoolean("on", false))) LocationService.start(getContext()); call.resolve(); }

    @PluginMethod public void requestLocation(PluginCall call) { Vault.plain(getContext()).edit().putBoolean("asked", true).apply(); if (Phone.canLocate(getContext())) info(call); else requestPermissionForAlias("location", call, "permissionDone"); }
    @PluginMethod public void requestBackground(PluginCall call) { if (Build.VERSION.SDK_INT < 29 || "always".equals(Phone.locPerm(getContext()))) info(call); else requestPermissionForAlias("background", call, "permissionDone"); }
    @PluginMethod public void requestNotifications(PluginCall call) { if (Build.VERSION.SDK_INT < 33 || Phone.canNotify(getContext())) info(call); else requestPermissionForAlias("notifications", call, "permissionDone"); }
    @PermissionCallback private void permissionDone(PluginCall call) { info(call); }

    @PluginMethod public void openSettings(PluginCall call) {
        String w = call.getString("which", "app"); Intent i = "location".equals(w) ? new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS) : "battery".equals(w) ? new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS) : new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName()));
        try { getActivity().startActivity(i); } catch (Exception e) { getActivity().startActivity(new Intent(Settings.ACTION_SETTINGS)); } call.resolve();
    }
    /** One fresh position while the app is open (SOS, "use where I am"). */
    @SuppressWarnings("deprecation")
    @PluginMethod public void position(PluginCall call) {
        Context c = getContext(); LocationManager m = (LocationManager) c.getSystemService(Context.LOCATION_SERVICE); if (!Phone.canLocate(c) || m == null) { call.resolve(new JSObject()); return; } Handler h = new Handler(Looper.getMainLooper()); boolean[] done = { false }; LocationListener[] self = new LocationListener[1];
        java.util.function.Consumer<Location> finish = l -> { if (done[0]) return; done[0] = true; try { m.removeUpdates(self[0]); } catch (Exception e) { /* already gone */ } h.removeCallbacksAndMessages(null); JSObject o = new JSObject(); if (l != null) { o.put("lat", l.getLatitude()); o.put("lng", l.getLongitude()); o.put("acc", l.hasAccuracy() ? l.getAccuracy() : 500); o.put("ts", LocationService.time(l)); } call.resolve(o); };
        self[0] = new LocationListener() { @Override public void onLocationChanged(Location l) { finish.accept(l); } @Override public void onStatusChanged(String p, int s, Bundle b) { } @Override public void onProviderEnabled(String p) { } @Override public void onProviderDisabled(String p) { } };
        h.post(() -> { try { for (String p : LocationService.providers(m)) m.requestLocationUpdates(p, 0L, 0f, self[0], Looper.getMainLooper()); } catch (SecurityException | IllegalArgumentException e) { finish.accept(null); return; }
            h.postDelayed(() -> { Location last = null; try { for (String p : LocationService.providers(m)) { Location l = m.getLastKnownLocation(p); if (l != null && System.currentTimeMillis() - LocationService.time(l) < 10 * 60000L && (last == null || LocationService.time(l) > LocationService.time(last))) last = l; } } catch (SecurityException e) { /* no permission */ } finish.accept(last); }, call.getInt("timeout", 12000)); });
    }
    @PluginMethod public void pushToken(PluginCall call) {
        try {
            Vault.plain(getContext()).edit().putString("firebase", call.getData().toString()).apply(); if (!((App) getContext().getApplicationContext()).firebase()) { call.resolve(new JSObject()); return; }
            FirebaseMessaging.getInstance().getToken().addOnCompleteListener(t -> { JSObject o = new JSObject(); if (t.isSuccessful()) o.put("token", t.getResult()); call.resolve(o); });
        } catch (Exception e) { call.resolve(new JSObject()); }
    }
    @PluginMethod public void shareText(PluginCall call) {
        try {
            File f = new File(getContext().getCacheDir(), "smart-muhafiz-data.json"); try (FileOutputStream o = new FileOutputStream(f)) { o.write(call.getString("text", "").getBytes(StandardCharsets.UTF_8)); }
            Uri u = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f); getActivity().startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("application/json").putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), null)); call.resolve();
        } catch (Exception e) { call.reject("share"); }
    }
}
