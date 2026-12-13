package app.quant.view;

import android.Manifest;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.webkit.JavascriptInterface;

/**
 * 웹 페이지에서 window.QuantAndroid로 부르는 함수들.
 * - notify: 웹뷰는 웹 알림 API를 지원하지 않아 안드로이드 알림으로 대신 띄웁니다.
 * - ready: 첫 차트를 그렸다고 알려 주면 스플래시를 걷어 냅니다.
 */
public class AppBridge {
    private static final String CHANNEL = "line_alerts";
    private final Activity activity;
    private final Runnable onReady;
    private int nextId = 1;

    AppBridge(Activity activity, Runnable onReady) {
        this.activity = activity;
        this.onReady = onReady;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "선 터치 알림", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("AI 작도 선에 가격이 닿으면 알립니다");
            activity.getSystemService(NotificationManager.class).createNotificationChannel(ch);
        }
    }

    @JavascriptInterface
    public void ready() {
        activity.runOnUiThread(onReady);
    }

    @JavascriptInterface
    public boolean canNotify() {
        if (Build.VERSION.SDK_INT < 33) return true;
        return activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
    }

    /** Android 13+는 알림 권한을 사용자에게 물어야 합니다. */
    @JavascriptInterface
    public void requestPermission() {
        if (Build.VERSION.SDK_INT >= 33 && !canNotify()) {
            activity.runOnUiThread(() -> activity.requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 1));
        }
    }

    @JavascriptInterface
    public void notify(String title, String body) {
        if (!canNotify()) return;
        // 알림을 누르면 앱으로 돌아옴(새로 띄우지 않고 기존 화면)
        Intent open = new Intent(activity, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(activity, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(activity, CHANNEL) : new Notification.Builder(activity);
        Notification n = b.setSmallIcon(R.drawable.ic_notify)
                .setColor(0xFFE8A33D)
                .setContentTitle(title)
                .setContentText(body)
                .setAutoCancel(true)
                .setContentIntent(pi)
                .build();
        activity.getSystemService(NotificationManager.class).notify(nextId++, n);
    }
}
