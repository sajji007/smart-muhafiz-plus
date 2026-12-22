package pk.zahi.muhafiz;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** After a restart or an app update, sharing continues only if the person had it on. */
public class BootReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) { String a = i.getAction(); if (!Intent.ACTION_BOOT_COMPLETED.equals(a) && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)) return; if (Vault.plain(c).getBoolean("sharing", false)) LocationService.start(c); }
}
