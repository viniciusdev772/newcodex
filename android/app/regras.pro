# Os nomes ficam, e as linhas também: a pilha de um erro que a pessoa envia se lê sem o mapa daquele APK.
-dontobfuscate
-keepattributes SourceFile,LineNumberTable

-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**
# O JGit cria classes pelo nome (mensagens, tipos de objeto).
-keep class org.eclipse.jgit.** { *; }
-dontwarn org.slf4j.**
-dontwarn org.eclipse.jgit.**
-dontwarn java.lang.management.**
-dontwarn javax.management.**
-dontwarn java.lang.ProcessHandle
-dontwarn com.googlecode.javaewah.**
-dontwarn org.ietf.jgss.**

# O R8 juntava estas duas com outra classe e criava um super.transferTo(), que só existe do Android 13 em diante (confere-api.py acusa).
-keep,allowobfuscation,allowshrinking class okio.Buffer$inputStream$1 { *; }
-keep,allowobfuscation,allowshrinking class okio.RealBufferedSource$inputStream$1 { *; }
