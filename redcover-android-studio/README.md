# Redcover Android Studio

Ye ek alag, complete Android Studio project folder hai. Ismein Redcover website
(`https://redcover.app`) ek native Android WebView app ki tarah open hoti hai.

## Android Studio me kaise open karein

1. Android Studio kholo.
2. **File > Open** par click karo aur is folder (`redcover-android-studio`) ko select karo.
3. Gradle sync hone do. Wrapper included hai (Gradle 9.4.1, AGP 9.2.1).
4. Android SDK 37 installed hona chahiye (Android Studio prompt karega to install kar do).
5. Emulator ya connected device select karke **Run** daba do.

## Details

- Package: `app.redcover.mobile`
- minSdk: 26 (Android 8.0+)
- compileSdk / targetSdk: 37
- Language: Java
- Internet permission included
- WebView me file upload chooser, external links in browser, aur back navigation supported hai

## Note

- External browser aur WebView ka session alag hota hai, isliye Google sign-in jaise
  flows ke liye app me "Open Redcover in browser" button diya gaya hai.
- Website ke camera/microphone ya custom OAuth features ke liye extra native
  integration chahiye hogi.
- Signing key included nahi hai; debug build seedha run ho jayega, release ke liye
  apni keystore configure karni hogi.
