package pk.zahi.muhafiz;

import android.app.Application;
import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;
import org.json.JSONObject;

/** Starts Firebase with the public values set in the admin panel, so no google-services.json is needed in the build. */
public class App extends Application {
    @Override public void onCreate() { super.onCreate(); Alerts.channels(this); firebase(); }

    boolean firebase() {
        try {
            if (!FirebaseApp.getApps(this).isEmpty()) return true;
            JSONObject f = new JSONObject(Vault.plain(this).getString("firebase", "{}")); if (!f.has("apiKey")) return false;
            FirebaseApp.initializeApp(this, new FirebaseOptions.Builder().setApiKey(f.getString("apiKey")).setApplicationId(f.getString("appId")).setProjectId(f.getString("projectId")).setGcmSenderId(f.getString("senderId")).build());
            return true;
        } catch (Exception e) { return false; }
    }
}
