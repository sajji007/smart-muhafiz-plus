package pk.zahi.muhafiz;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

public class PushService extends FirebaseMessagingService {
    @Override public void onMessageReceived(RemoteMessage m) { Map<String, String> d = m.getData(); String id = d.get("id"); if (id == null || Vault.get(this, "device") == null) return; if (Alerts.show(this, id, d.get("title"), d.get("body"), "1".equals(d.get("urgent")))) Alerts.ack(this, new JSONArray().put(id)); }
    @Override public void onNewToken(String t) { String id = Vault.plain(this).getString("deviceId", null); if (id != null) new Thread(() -> { try { Api.call(this, "POST", "/device", new JSONObject().put("id", id).put("push_token", t)); } catch (Exception e) { /* the app sends it again when opened */ } }).start(); }
}
