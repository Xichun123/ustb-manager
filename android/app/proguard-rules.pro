-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod

# Keep Kotlinx Serialization generated serializers
-keepclassmembers class kotlinx.serialization.json.** {
    *** Companion;
}
-keepclasseswithmembers class * {
    public static kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class com.xichun.ustbmanager.core.model.**$$serializer { *; }
-keepclassmembers class com.xichun.ustbmanager.core.model.** {
    *** Companion;
}
-keepclasseswithmembers class com.xichun.ustbmanager.core.model.** {
    kotlinx.serialization.KSerializer serializer(...);
}

# OkHttp
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn org.jsoup.**
