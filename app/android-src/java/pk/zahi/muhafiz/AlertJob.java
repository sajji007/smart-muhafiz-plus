package pk.zahi.muhafiz;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;

/** Android runs this about every 15 minutes (it may be later in battery saving). */
public class AlertJob extends JobService {
    static void plan(Context c, boolean on) {
        JobScheduler s = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE); if (s == null) return; if (!on) { s.cancel(41); return; }
        if (s.getPendingJob(41) == null) s.schedule(new JobInfo.Builder(41, new ComponentName(c, AlertJob.class)).setPeriodic(15 * 60 * 1000L).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true).build());
    }
    @Override public boolean onStartJob(JobParameters p) {
        new Thread(() -> { boolean retry = false; try { Alerts.collect(this); if (Vault.plain(this).getBoolean("sharing", false)) LocationService.start(this); } catch (Api.SignedOut e) { plan(this, false); } catch (Exception e) { retry = true; } jobFinished(p, retry); }).start(); return true;
    }
    @Override public boolean onStopJob(JobParameters p) { return true; }
}
