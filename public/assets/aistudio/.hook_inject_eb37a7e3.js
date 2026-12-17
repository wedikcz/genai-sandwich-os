'use strict';
Java.perform(function() {
    console.log("[+] X6880 Universal Hook Engine Active");
    // Log
    var Log = Java.use("android.util.Log");
    Log.v.overload('java.lang.String', 'java.lang.String').implementation = function(t,m){console.log("[LOG]"+t+":"+m);return this.v(t,m);};
    Log.d.implementation = function(t,m){console.log("[LOG]"+t+":"+m);return this.d(t,m);};
    Log.e.implementation = function(t,m){console.log("[LOG]"+t+":"+m);return this.e(t,m);};
    // Crypto
    var Cipher = Java.use("javax.crypto.Cipher");
    Cipher.init.overload('int', 'java.security.Key').implementation = function(m,k){
        console.log("[CRYPTO] init mode="+m);
        try{if(k.getEncoded){var h=[];for(var i=0;i<k.getEncoded().length;i++)h.push(('0'+(k.getEncoded()[i]&0xFF).toString(16)).slice(-2));console.log("[CRYPTO] KEY: "+h.join(''));}}catch(e){}
        return this.init(m,k);
    };
    // SharedPreferences
    var SP = Java.use("android.content.SharedPreferences");
    SP.getString.implementation = function(k,d){var v=this.getString(k,d);console.log("[SP] get("+k+")="+v);return v;};
    SP.edit().putString.implementation = function(k,v){console.log("[SP] put("+k+","+v+")");return this.putString(k,v);};
    // URL
    var URL = Java.use("java.net.URL");
    URL.openConnection.implementation = function(){console.log("[NET] "+this.toString());return this.openConnection();};
    // WebView
    var WV = Java.use("android.webkit.WebView");
    WV.loadUrl.implementation = function(u){console.log("[WEB] "+u);return this.loadUrl(u);};
    // Toast (Debug)
    var Toast = Java.use("android.widget.Toast");
    Toast.show.implementation = function(){console.log("[TOAST] "+this.getText());return this.show();};
    // Runtime exec (Command injection detection)
    var RT = Java.use("java.lang.Runtime");
    RT.exec.overload('[Ljava.lang.String;').implementation = function(a){console.log("[EXEC] "+a.join(" "));return this.exec(a);};
    console.log("[+] All hooks deployed");
});
