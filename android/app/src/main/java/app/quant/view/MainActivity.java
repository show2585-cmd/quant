package app.quant.view;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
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
    private WebView web;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        // 웹뷰는 패딩을 무시하고 그 아래까지 그리므로, 시스템 바 여백은 감싸는 레이아웃에 줍니다.
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xFF08090C);
        web = new WebView(this);
        web.setBackgroundColor(0xFF08090C);
        root.addView(web);
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true); // 드로잉·설정(localStorage)
        s.setTextZoom(100); // 시스템 글꼴 크기로 레이아웃이 깨지지 않게

        // 웹에서 window.QuantAndroid.notify(...)로 안드로이드 알림을 띄움(선 터치 알림).
        // 다른 사이트는 외부 브라우저로 열리므로 이 함수는 우리 페이지에서만 보입니다.
        web.addJavascriptInterface(new NotifyBridge(this), "QuantAndroid");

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
