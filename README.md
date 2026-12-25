# 電子平板（Android）

トータルステーション（TS）の観測値から、現場で平面図を描くアプリです。Android 7.0 以上。観測と作図に通信回線は要りません（更新の確認だけ使います）。

**開発中の試作版です。実機での確認が済んでいないため、実務には使わないでください。** ニコン・トリンブル、Trimble とは関係のない非公式のアプリです。

## 入れ方
1. Android 端末のブラウザで [denshi-heiban.apk](https://github.com/taki-m-u-r-a/denshi-heiban/raw/main/dist/denshi-heiban.apk) を開いてダウンロードする
2. ダウンロードしたファイルを開く。「提供元不明のアプリ」の許可を求められたら許可する

2回目からは、アプリの「現場」→「更新を確認」で新しい版に更新できます。

## できること
- 基準点の読み込み（SIMA / CSV）と手入力
- 器械設置: 既知点＋後視、後方交会（測距あり・2点以上、最小二乗）。較差と残差を表示
- 現況観測: 属性を選んで観測すると同時に結線・記号を作図。複数属性の同時作図、曲線、3点で四角、オフセット（奥・右・上）
- 測設: 点への誘導、測線からの追加距離と離れ
- 図面編集: 選択、属性変更、手動結線、文字、距離・面積、取り消し・やり直し
- 書き出し: DXF（R12）、SIMA、CSV、観測手簿、控え（JSON）
- S7通信テスト。届いたデータを文字と16進で記録・保存（S7へは何も送らない）
- 通信の記録は1件ごとに端末へ保存し、途中で落ちても残る（保存・共有できる）
- 練習モード（模擬TS）。実機なしで全機能を試せます

## TSとの通信について（2026-12-25 時点）
公開資料で確認できたこと
- guider の「TSモード」は、S7のTCUで efit+ を動かし、プログラム選択画面の「TS」タブを開いた状態で通信する方式と考えられる。別会社のアプリの設定記事に、S7のTCUで「TS」タブを開くと「外部機器接続中」になるとある
  https://mogura.livedoor.biz/archives/52539916.html
- Android の測量アプリ A-Survey は、S7 を「FALDY-E,i(無線)」の設定で動作確認済みとしている。Android からの接続自体は実例がある
  https://a-survey.d.dooo.jp/page117.html
- 福井コンピュータの FIELD-TERRACE（Android）は、TCUを外したSシリーズの内蔵Bluetoothへ直接つなぎ、自動追尾もできる
  https://const.fukuicompu.co.jp/user/products/fieldterrace/?p=5118&post_id=5118
- efit+ for TCU Ver.1.3.11.0 で、TSモードに遠隔操作用の「NTRoboプロトコル」が加わった（対応は GUIDER ZERO の Robotic PILOT のみ）
  https://www.nikon-trimble.co.jp/support/software_download/tcu/ver/ver13110.htm
- GUIDER ZERO の「NTRobo(Direct)」は、TCUを外してS7本体のBluetoothにつなぐ
  https://sv-support.zendesk.com/hc/ja/articles/6479518380057
- Trimble の開発キット TPSDK は Sシリーズに対応し、ライセンスが必要
  https://developer.trimblegeospatial.com/tpsdk_windows/overview/ ・ https://developer.trimblegeospatial.com/tpsdk_windows/faq/
- Trimble Access には観測値を外部へ流す「データ出力」機能がある
  https://help.fieldsystems.trimble.com/trimble-access/latest/en/instrument-data-output.htm

まだ確認できていないこと
- TSモード（FALDY系）と NTRobo の命令・データの並び。「S7通信テスト」で、S7側の操作で測ったときに届くデータを記録して調べる
- TPSDK の Android 版で Sシリーズを操作できるか（FAQ は Android/iOS に触れているが、概要は Windows 向けの説明）
- GDM 形式の実際の1行の並び。資料にはラベル番号だけがあり、例がない。「7=… 8=… 9=…」を想定して作った
- 実機での動作（端末・TSとも）

Sシリーズ本体を直接操作するには、`app/src/main/assets/js/ts.js` に同じ形のドライバを1つ追加します。

## 構成
- `app/src/main/assets/` 画面と計算（JavaScript、外部ライブラリなし）
- `app/src/main/java/` Bluetooth・保存・ファイル選択
- `test/run.js` 計算のテスト（`node --test test/run.js`）、`test/ui.js` と `test/ui_bt.js` 画面のテスト（Playwright）
- `build.sh` APK の作成（Ubuntu: `apt install aapt apksigner zipalign dalvik-exchange libandroid-23-java openjdk-21-jdk-headless`）。署名鍵の場所とパスワードを環境変数 `KEYSTORE`・`KEYSTORE_PASS` で渡す
- `release.sh` 版の公開。`AndroidManifest.xml` の `versionCode` と `versionName` を上げてから実行し、`dist/` をコミットする
- `dist/` 配布中のAPKと更新情報。アプリの更新機能はここを見る

署名鍵はリポジトリに含めていません。別の鍵で署名したAPKでは、配布中のアプリを上書きできません。
