package pk.zahi.muhafiz;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.Build;
import org.json.JSONArray;
import org.json.JSONObject;

/** Shows alerts and tells the server only about those that were really shown on this phone. */
final class Alerts {
    static final String SOS = "sos", NORMAL = "alerts", SHARING = "sharing";
    static boolean urdu(Context c) { return !"en".equals(Vault.plain(c).getString("lang", "ur")); }
    static void channels(Context c) {
        if (Build.VERSION.SDK_INT < 26) return; NotificationManager m = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE); boolean u = urdu(c);
        NotificationChannel s = new NotificationChannel(SOS, u ? "ہنگامی SOS" : "Emergency SOS", NotificationManager.IMPORTANCE_HIGH);
        s.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM), new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build()); s.enableVibration(true); s.setVibrationPattern(new long[] { 0, 700, 300, 700, 300, 700 }); s.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        m.createNotificationChannel(s); m.createNotificationChannel(new NotificationChannel(NORMAL, u ? "خاندان کے الرٹ" : "Family alerts", NotificationManager.IMPORTANCE_DEFAULT));
        m.createNotificationChannel(new NotificationChannel(SHARING, u ? "لوکیشن شیئرنگ آن ہے" : "Location sharing is on", NotificationManager.IMPORTANCE_LOW));
    }
    static Notification.Builder builder(Context c, String channel) {
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, channel) : new Notification.Builder(c);
        Intent i = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return b.setSmallIcon(R.drawable.ic_stat_shield).setColor(0xFF1C5FC4).setContentIntent(PendingIntent.getActivity(c, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
    }
    @SuppressWarnings("deprecation")
    static boolean show(Context c, String id, String title, String body, boolean urgent) {
        if (!Phone.canNotify(c)) return false; NotificationManager m = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE); String ch = urgent ? SOS : NORMAL;
        if (Build.VERSION.SDK_INT >= 26) { NotificationChannel x = m.getNotificationChannel(ch); if (x != null && x.getImportance() == NotificationManager.IMPORTANCE_NONE) return false; }
        Notification.Builder b = builder(c, ch).setContentTitle(title).setContentText(body).setStyle(new Notification.BigTextStyle().bigText(body)).setAutoCancel(true).setCategory(urgent ? Notification.CATEGORY_ALARM : Notification.CATEGORY_STATUS);
        if (Build.VERSION.SDK_INT < 26 && urgent) b.setPriority(Notification.PRIORITY_MAX).setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)).setVibrate(new long[] { 0, 700, 300, 700 });
        m.notify(id, 7, b.build()); return true;
    }
    static void ack(Context c, JSONArray ids) { if (ids.length() == 0) return; try { Api.call(c, "POST", "/alerts/ack", new JSONObject().put("ids", ids)); } catch (Exception e) { /* asked again next time */ } }
    /** Collects waiting alerts. Used by the sharing service and every 15 minutes by AlertJob, so alerts arrive even without Firebase. */
    static synchronized void collect(Context c) throws Exception {
        JSONArray l = Api.call(c, "GET", "/device/alerts", null).getJSONArray("alerts"), shown = new JSONArray();
        for (int i = l.length() - 1; i >= 0; i--) { JSONObject a = l.getJSONObject(i); if (show(c, a.getString("id"), a.getString("title"), a.optString("body"), a.optBoolean("urgent"))) shown.put(a.getString("id")); }
        ack(c, shown);
    }
}
