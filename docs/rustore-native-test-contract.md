# RuStore: следующий гейт после офлайн www

**Это тестовый контракт, не Android-проект, не APK/AAB и не результат модерации.** Тестовое имя пакета `invalid.packaging.tidepost.offlinecheck` намеренно непроизводственное; его нельзя использовать в карточке. Ключи не генерируются, телефоны и эмуляторы не подключаются. На проверенных компьютерах не ставили Gradle, Android SDK или npm-пакеты.

## Что взято из проверенного примера

У Realm Guardians на [точной ревизии da4f57a](https://github.com/Xsenus/realm-guardians/tree/da4f57acb43af3461f4304b339389a6ca3fbf1ee) зафиксированы [Capacitor 8.7.1](https://github.com/Xsenus/realm-guardians/blob/da4f57acb43af3461f4304b339389a6ca3fbf1ee/package.json), [Gradle 8.14.3 и SHA дистрибутива](https://github.com/Xsenus/realm-guardians/blob/da4f57acb43af3461f4304b339389a6ca3fbf1ee/android/gradle/wrapper/gradle-wrapper.properties), [AGP 8.13.0](https://github.com/Xsenus/realm-guardians/blob/da4f57acb43af3461f4304b339389a6ca3fbf1ee/android/build.gradle) и [compile/target API 36](https://github.com/Xsenus/realm-guardians/blob/da4f57acb43af3461f4304b339389a6ca3fbf1ee/android/variables.gradle). Это проверенные ориентиры для выбранного тестового контура, а не подтверждённая сборка Tidepost. Для Tidepost предложены JDK 21, Build Tools 36.0.0 и минимальный API 26 именно для первого локального теста (у Realm minSdk 24). Не копируем ID, подпись, магазинный профиль, ориентацию, платежи, рекламный Maven-репозиторий или лицензии чужой игры. До подстраивания профиля под выпуск сверить [Android Capacitor](https://capacitorjs.com/docs/android) и [актуальные правила RuStore](https://www.rustore.ru/help/developers/publishing-and-verifying-apps/requirement-apps).

## Команды и гейты

```text
python scripts/check_android_offline.py probe
python qa/android_native_contract_test.py
```

Первая команда только проверяет заранее имеющиеся JDK, точные SDK/Build Tools, офлайн-распаковку Gradle и сохранённый архив дистрибутива по SHA-256, следы Android Gradle Plugin и версии Capacitor core/android/cli. Можно передать конкретные `--sdk`, `--gradle-cache`, `--node-modules` для одобренного стенда. При отсутствии входов возвращает код 2 и конкретные причины. Зелёный список кеша не доказывает наличие всех транзитивных зависимостей или готовность Android. На ILYA есть Java и javac 21.0.2, восемь пунктов кеша отсутствуют. В выделенном облачном месте Java runtime 21.0.13.1, компилятор javac, Android SDK, локальный Gradle/AGP и npm Capacitor в проверенных местах не найдены. Загрузку или установку не запускали.

После отдельного разрешения на существующий офлайн-стенд подготовить **новый** проект с тестовым ID из `qa/android-offline/capacitor.test.json`, стабильным `https://localhost`, конечным `www` из точно проверенного пакета и выключенными live reload/cleartext/debug. Перед любым запуском Gradle не давать wrapper скачивать отсутствующий дистрибутив; сначала проверять кеш и SHA. `mergeReleaseManifest`/сборку разрешать только на стенде с подтверждённой офлайн-изоляцией. Пока можно проверить фактические входы будущей сборки без запуска SDK:

```text
python scripts/check_android_offline.py verify-inputs --manifest <merged-AndroidManifest.xml> --capacitor-config <generated-capacitor.config.json> --public-dir <android/app/src/main/assets/public> --web-zip <verified-webdir.zip> --expected-source <trusted-commit> --expected-site-sha <trusted-site-sha256>
```

Команда сверяет effective manifest (не raw overlay): точный временный пакет и версия, min/target, отсутствие permissions в том числе INTERNET, отсутствие внешних компонентов, deeplinks, cleartext, backup и debug. Должен быть один главный launcher с `MAIN/LAUNCHER`. Проверка отклоняет неизвестные автоматически добавленные bridge-файлы (в том числе Cordova): список для реального sync менять только после просмотра фактических файлов и отдельного теста. Она сверяет **фактический** `assets/public` с теми же тремя байтово проверенными игровыми файлами в ZIP, не только наличие файла в папке. Ожидаемые source/site SHA берутся из доверенной standalone-квитанции, не из ZIP. Синтетические `merged-manifest.fixture.xml` и JSON показывают контракт; они не созданы Android Gradle Plugin.

Даже после успешного preflight остаются: фактическая сборка test-only unsigned release и проверка package byte content/merged manifest заново; реальная автономность, первый запуск/Back/фон/поворот/звук и сохранения в Android WebView; подпись владельца, APK/AAB, возраст, политика, поддержка и отдельная подача. См. [официальные правила подписей](https://www.rustore.ru/help/developers/publishing-and-verifying-apps/app-publication/apk-signature). Проверки отпечатков, сайта и тестового ZIP **не** являются цифровой подписью, допуском или фактом нативного запуска.
