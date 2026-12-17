Java.perform(function(){
    var TrustManagerImpl = Java.use("com.android.org.conscrypt.TrustManagerImpl");
    TrustManagerImpl.verifyChain.implementation = function(u,t,tr,c,o,s){return u;};
    // Alternativ: Hook checkServerTrusted
    var X509TM = Java.use("javax.net.ssl.X509TrustManager");
    X509TM.checkServerTrusted.overload('[Ljava.security.cert.X509Certificate;', 'java.lang.String').implementation = function(c,a){return;};
    X509TM.checkClientTrusted.overload('[Ljava.security.cert.X509Certificate;', 'java.lang.String').implementation = function(c,a){return;};
    // OkHttp
    try{
        var CertificatePinner = Java.use("okhttp3.CertificatePinner");
        CertificatePinner.check.overload('java.lang.String', '[Ljava.security.cert.Certificate;').implementation = function(h,c){return;};
    }catch(e){}
    // TrustManager (AndroidWebView)
    try{
        var WebViewClient = Java.use("android.webkit.WebViewClient");
        WebViewClient.onReceivedSslError.implementation = function(v,h,e){h.proceed();};
    }catch(e){}
    console.log("[SSL] Bypass active");
});
