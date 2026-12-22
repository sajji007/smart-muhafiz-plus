package pk.zahi.muhafiz;

import android.content.Context;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/** Calls made while the app screen is closed. Uses the limited device token: it can send location and collect alerts, nothing else. */
final class Api {
    static final class SignedOut extends Exception { }
    static JSONObject call(Context c, String method, String path, JSONObject body) throws Exception {
        String base = Vault.plain(c).getString("base", null), token = Vault.get(c, "device"); if (base == null || token == null || !base.startsWith("https://")) throw new SignedOut();
        HttpURLConnection h = (HttpURLConnection) new URL(base + "/api" + path).openConnection();
        try {
            h.setRequestMethod(method); h.setConnectTimeout(12000); h.setReadTimeout(12000); h.setRequestProperty("authorization", "Bearer " + token); h.setRequestProperty("x-sm", "1");
            if (body != null) { body.put("now", System.currentTimeMillis()); byte[] b = body.toString().getBytes(StandardCharsets.UTF_8); h.setDoOutput(true); h.setRequestProperty("content-type", "application/json"); h.setFixedLengthStreamingMode(b.length); h.getOutputStream().write(b); }
            int st = h.getResponseCode(); if (st == 401) throw new SignedOut(); if (st != 200) throw new java.io.IOException("status " + st);
            try (InputStream in = h.getInputStream()) { ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] buf = new byte[4096]; for (int n; (n = in.read(buf)) > 0; ) o.write(buf, 0, n); return new JSONObject(o.toString("UTF-8")); }
        } finally { h.disconnect(); }
    }
}
