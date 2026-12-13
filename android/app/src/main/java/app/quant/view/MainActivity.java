package app.quant.view;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.ViewTreeObserver;
import android.view.animation.PathInterpolator;
import android.widget.ImageView;
import android.view.WindowInsets;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.window.OnBackInvokedDispatcher;

/** 배포된 웹(보기 전용)을 전체 화면 웹뷰로 띄웁니다. */
public class MainActivity extends Activity {
    private static final Uri HOME = Uri.parse(BuildConfig.HOME_URL);
    /** 웹이 ready()를 부르지 않아도 이 시간이 지나면 스플래시를 걷어 냄 */
    private static final long SPLASH_MAX_MS = 5000;
    private static final PathInterpolator EASE = new PathInterpolator(0.2f, 0f, 0f, 1f);
    private WebView web;
    private FrameLayout root;
    private ImageView legacySplash; // Android 12 미만은 시스템 스플래시가 없어 직접 그림
    private boolean ready = false;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        // 웹뷰는 패딩을 무시하고 그 아래까지 그리므로, 시스템 바 여백은 감싸는 레이아웃에 줍니다.
        root = new FrameLayout(this);
        root.setBackgroundColor(0xFF08090C);
        web = new WebView(this);
        web.setBackgroundColor(0xFF08090C);
        web.setAlpha(0f); // 첫 차트가 그려지면 페이드인
        root.addView(web);
        setContentView(root);
        setupSplash();

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true); // 드로잉·설정(localStorage)
        s.setTextZoom(100); // 시스템 글꼴 크기로 레이아웃이 깨지지 않게

        // 웹에서 window.QuantAndroid.notify(...)로 안드로이드 알림을 띄움(선 터치 알림).
        // 다른 사이트는 외부 브라우저로 열리므로 이 함수는 우리 페이지에서만 보입니다.
        web.addJavascriptInterface(new AppBridge(this, this::onWebReady), "QuantAndroid");

        // 같은 사이트는 앱 안에서, 다른 사이트 링크는 외부 브라우저로
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (HOME.getHost().equals(u.getHost())) return false;
                startActivity(new Intent(Intent.ACTION_VIEW, u));
                return true;
            }
        });

        // Android 15+는 화면이 상태바·내비게이션 바 아래까지 그려지므로 그만큼 여백을 줍니다.
        if (Build.VERSION.SDK_INT >= 30) {
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                Insets b = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime());
                v.setPadding(b.left, b.top, b.right, b.bottom);
                return WindowInsets.CONSUMED;
            });
        }

        // 뒤로가기: 웹 기록이 있으면 뒤로, 없으면 종료 (Android 13+ 방식)
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, () -> {
                if (web.canGoBack()) web.goBack();
                else finish();
            });
        }

        if (saved != null) web.restoreState(saved);
        else web.loadUrl(HOME.toString());
    }

    /** 스플래시: 웹이 첫 차트를 그릴 때까지 유지하고, 걷어 낼 때 마크가 살짝 커지며 사라짐 */
    private void setupSplash() {
        if (Build.VERSION.SDK_INT >= 31) {
            // 준비될 때까지 첫 프레임을 그리지 않으면 시스템 스플래시가 계속 보입니다(웹은 그동안 로드).
            root.getViewTreeObserver().addOnPreDrawListener(new ViewTreeObserver.OnPreDrawListener() {
                @Override
                public boolean onPreDraw() {
                    if (!ready) return false;
                    root.getViewTreeObserver().removeOnPreDrawListener(this);
                    return true;
                }
            });
            getSplashScreen().setOnExitAnimationListener(splash -> {
                View icon = splash.getIconView();
                if (icon != null) icon.animate().scaleX(1.25f).scaleY(1.25f).alpha(0f).setDuration(420).setInterpolator(EASE).start();
                splash.animate().alpha(0f).setStartDelay(90).setDuration(420).setInterpolator(EASE).withEndAction(splash::remove).start();
            });
        } else {
            legacySplash = new ImageView(this);
            legacySplash.setImageResource(R.drawable.ic_mark);
            legacySplash.setBackgroundColor(0xFF0B0D11);
            legacySplash.setScaleType(ImageView.ScaleType.CENTER);
            root.addView(legacySplash, new FrameLayout.LayoutParams(-1, -1, Gravity.CENTER));
        }
        new Handler(Looper.getMainLooper()).postDelayed(this::onWebReady, SPLASH_MAX_MS);
    }

    private void onWebReady() {
        if (ready) return;
        ready = true;
        root.invalidate(); // 막아 둔 첫 프레임을 그리게 함 → 스플래시 퇴장 애니메이션
        web.animate().alpha(1f).setStartDelay(120).setDuration(380).setInterpolator(EASE).start();
        if (legacySplash != null) {
            View s = legacySplash;
            s.animate().alpha(0f).scaleX(1.15f).scaleY(1.15f).setDuration(380).setInterpolator(EASE)
                    .withEndAction(() -> root.removeView(s)).start();
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }
}
