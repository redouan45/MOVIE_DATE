#!/bin/bash
# Makes out/MovieDate-Android.apk. Set KEYSTORE and KEYPASS to the signing key and its password.
set -e; cd "$(dirname "$0")"; V=$(realpath ../vendor); JAR=${ANDROID_JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}
: "${KEYSTORE:?Set KEYSTORE to the signing key}" "${KEYPASS:?Set KEYPASS to its password}"; export KEYPASS
JH=$(dirname $(dirname $(readlink -f $(which javac))))
rm -rf ./out; mkdir -p out/{gen,cls,dex,stub} assets ../out
cp ../dist/helper.cjs assets/; sed 's/so your computer is converting it live/so this device is converting it live/' ../dist/index.html > assets/index.html
aapt package -f -m -J out/gen -M AndroidManifest.xml -S res -I $JAR
./libs.sh; P=$V/player; LIBS=$(ls $P/media3-*.jar $P/guava-*.jar $P/failureaccess-*.jar $P/collection-*.jar $P/exifinterface-*.jar $P/annotation-*.jar)
javac -nowarn -source 8 -target 8 -cp "$P/android.jar:$(echo $LIBS | tr ' ' :)" -d out/cls $(find src out/gen -name '*.java') 2>&1 | grep -v -i 'warning\|JAVA_\|^Note' || true
# Stops when the player needs a part that isn't here: the app would close as soon as it's used.
java -cp $P/r8-*.jar com.android.tools.r8.R8 --release --min-api 24 --lib $P/android.jar --pg-conf keep.txt --output out/dex $(find out/cls -name '*.class') $LIBS
[ -f out/dex/classes.dex ] && [ ! -f out/dex/classes2.dex ]
echo 'void open(){}void dup2(){}void chdir(){}void setenv(){}void strlen(){}void memcpy(){}void calloc(){}void pthread_mutex_lock(){}void pthread_mutex_unlock(){}void pthread_key_create(){}void pthread_setspecific(){}void pthread_getspecific(){}void memalign(){}void realloc(){}void memset(){}void abort(){}void syscall(){}' > out/stub/c.c
for t in "arm64-v8a aarch64-linux-android24 arm64" "armeabi-v7a armv7a-linux-androideabi24 arm"; do set -- $t; D=out/lib/$1; mkdir -p $D
  C="clang --target=$2 -fuse-ld=lld -nostdlib -fPIC -shared -O2 -fno-builtin -fno-stack-protector -Wl,--hash-style=both"
  $C -Wl,-soname,libc.so -o out/stub/libc-$1.so out/stub/c.c
  $C -nostdlibinc -Ijni/inc -I$JH/include -I$JH/include/linux -Wl,-soname,libengine.so -Wl,-z,defs -o $D/libengine.so jni/shim.c jni/tls.c out/stub/libc-$1.so $V/nm/package/android/libnode/bin/$1/libnode.so
  cp $V/nm/package/android/libnode/bin/$1/libnode.so $V/rn/x/$1/libc++_shared.so $D/; python3 patch_ff.py $V/ffmpeg-linux-$3 $D/libffmpeg.so; done
aapt package -f -M AndroidManifest.xml -S res -A assets -I $JAR -F out/base.apk
(cd out/dex && zip -q ../base.apk classes.dex); (cd out && zip -qr -9 base.apk lib)
zipalign -f 4 out/base.apk out/aligned.apk
apksigner sign --ks "$KEYSTORE" --ks-pass env:KEYPASS --min-sdk-version 24 --out ../out/MovieDate-Android.apk out/aligned.apk
