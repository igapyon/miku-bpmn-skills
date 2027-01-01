# miku-bpmn 4拡張子方式への移行計画

2026-12-31 提案。対象は v0.6.6 を基に開発中の miku-bpmn。版数と移行順は仮案。実装担当は [Sol 向け実装計画](four-file-implementation-plan.md) を参照する。

## 最初の到達点

版数を提案し、人が承認・再検討・中止を選ぶ小さな例を作る。まず Markdown で判断材料を読み、Mermaid で戻り先を確認できるところまで進める。そこで手順を書きやすいかを確かめてから実行系に進む。既存の [次期設計の実装計画](process-implementation-plan.md) と [P9xxxx の比較試験](p9xxxx-execution-ux.md) は維持する。P90010 は ZIP の試験で使うため、この例の仮番号を P90013 とする。

## 同じ基底名で管理する情報

| skills/igapyon-miku-bpmn/examples/split/P90013/ 配下 | 必要性 | 編集者と責務 |
|---|---|---|
| P90013-00000.md | 必須 | 人・AI が目的、各工程の指示、判断材料、入出力契約、完了条件を書く |
| P90013-00000.bpmn | 必須 | 人・AI が BPMN XML で順序、条件、戻り先、呼び出しを定義する |
| P90013-00000.mmd | 任意 | 共通 CLI が XML から生成する閲覧用の図。同梱例では生成して収録する |
| P90013-00000.mjs | Service Task がある場合に必要 | 開発者が要素 ID ごとに機械処理を実装する |

P00002-00000 と P00002-00001 のような親子番号を維持し、各定義に同じ規則を適用する。工程は安定した BPMN 要素 ID で結ぶ。表示名や Markdown の並びを変更しても遷移は変わらない。共通 CLI が実行位置、待機、再開、親への復帰を管理する。図の修正は XML に戻して再生成する。

## どのファイルからでも同じ場所を探せるようにする

定義の基底名と XML 要素 ID の組をアンカーにする。例は `P90013-00000#Read`。工程、イベント、分岐、矢印ごとに、XML の id、本文の見出しまたは注記、図のソース行、該当する実装の関数を相互に引けるようにする。共通 CLI が現在のファイルから位置を求める。人が行番号やリンク集を保守する必要はない。最初の試作で図の「再検討」の矢印から XML の条件と Markdown の説明を、実装の Read から図と本文を引いてみる。

下方互換性の優先度は低い。旧パーサーや状態形式の維持に新設計を合わせる必要はない。過去の試行を比較材料にし、回答の訂正、引き継ぎ、待機位置の特定、二重操作の防止を新方式でも確かめる。旧データを黙って上書きしない。

## 試作する仕事

```mermaid
flowchart TD
  S((開始)) --> R[模擬データから版数を取得]
  R --> P[AI が次の版数と理由を提案]
  P --> U[人が回答]
  U --> G{回答}
  G -->|承認| W[模擬データを更新]
  G -->|再検討| P
  G -->|中止| C((中止))
  W --> E((完了))
```

上図は計画の説明用。試作後は生成した図で確認する。読み取りと更新を JavaScript に任せ、実リポジトリの版数、Git、GitHub には作用させない。

## 工程と完了条件

| Phase | 作業 | 次へ進む条件 | 版数案 |
|---|---|---|---|
| 1 | docs/process-file-format.md に命名、必須条件、ID、契約、アンカー規約を明記 | 仕様から一式を書ける | v0.7.0 |
| 2 | P90013 の4ファイルを試作 | 3経路と担当が読め、手書きの期待図がある | v0.7.0 |
| 3 | 既存 XML 読み込み処理を使い、探索と相互照合を実装 | 欠落、重複、型違い、未対応要素を実行前に特定できる | v0.7.1 |
| 4 | Mermaid 生成と差分検出を追加 | 分岐、合流、戻り、呼び出しを再現し、再生成結果が安定する | v0.7.2 |
| 5 | 共通 CLI で XML の遷移を実行 | 代替の処理結果を与えて3経路、途中再開、親子復帰を確認できる | v0.8.0 |
| 6 | 個別 mjs を接続し、型検証、エラー回復、二重更新防止を実装 | 実際の模擬ファイルで人・AI・JavaScript が連携する | v0.8.1 |
| 7 | 同じ仕事を既存方式と比較 | 採用、修正後再評価、保留の判断と根拠が残る | v0.9.0 |
| 8 | 採用後に同梱例と配布物を段階移行 | 変更点と移行手順が揃う | v0.9.0〜v1.0.0 |

Phase 7 の機械比較では、[`markdown-v1` の P90013 fixture](https://github.com/igapyon/miku-bpmn/blob/devel/tests/markdown/P90013-legacy.md) と4ファイル方式で、承認・1回の再検討後の承認・中止を同じ入力と回答順で実行し、提案値、模擬更新回数、最終値を照合します。旧 fixture は再検討を一度だけ記述しており、複数回の任意ループは比較できません。この試験は経路結果の一致を調べるもので、人に提示する実際の質問文の比較と採用判断に必要な可読性・保守性の評価は別途残ります。

最初の区切りでは Phase 1、2、3 の読み込み部分、4 の図生成を先行する。版数ごとの公開は別途判断する。

### Phase 7 comparison

P90013 は採用判断前の比較用 fixture として保持します。両形式に `current=1.2.3` を渡し、初回提案 `1.2.4`、再検討時 `1.2.5`、回答順 `approve`、`revise → approve`、`cancel` を固定しました。`tests/split.test.mjs` の比較では、提案列、承認回数を表す模擬更新回数、最終値が一致します。承認は `1.2.4` を1回書き込み、再検討後の承認は `1.2.5` を1回書き込み、中止は書き込み0回で最終値なしです。

| 比較項目 | `markdown-v1` | `split-v1` | 確認結果 |
| --- | --- | --- | --- |
| 待機位置 | 初回 `Review`、再検討後 `ReviewAgain` | `P90013-00000#Review`。再検討後は同じ ID を再訪 | どちらも提案後に人を待ちます。工程の分け方が異なります。 |
| 判断材料 | 表示名は `[miku-bpmn] 最初の確認`。本文は `approve` / `revise` / `cancel` を案内し、Review の入力には現在値だけが渡ります。 | 本文は現在値・提案・理由を示すよう指示し、入力に3値を含め、日本語の承認・再検討・中止を受け付けます。 | 実行時 CLI の出力で確認しました。split 形式のほうが人に示す材料を明示します。 |
| 終了値・更新回数 | `1.2.4` または `1.2.5`、中止は値なし | 同じ | 上記3経路で一致します。 |
| 再検討の回数 | fixture に1回分を記述。2回目の再検討は終了 | BPMN の `Route → Propose` で再提案を繰り返せる | 2回以上の再検討は比較できません。旧 fixture がその経路を定義していないためです。 |
| 手編集するファイル数・本文量 | Markdown 1ファイル、95行・1,975 bytes | BPMN / Markdown / mjs の3ファイル、計149行・5,622 bytes。生成 mmd は35行・748 bytes | split 形式は情報を分け、本文量が増えます。bytes は AI の読取 token 数を表しません。 |

Mermaid は配布 ZIP を展開した環境で生成と `--check` が成功しました。P90013 の Review を両形式で同じ値とともに提示し、利用者の「つづけて・すすめて」を比較用の両 run への承認として扱いました。旧形式と split形式はともに模擬版数 `1.2.4` で完了し、各1回だけ書き込みました。これは人との実対話を通した同一経路の確認です。利用者による案内の優劣評価、表示ビューアでの実描画、AI が実際に読んだ token 数、旧形式と split形式の配布 ZIP サイズ差は未計測です。後続の「つづけて・すすめて」を split-v1 の採用と Phase 8 着手の指示として受け取り、同形式での移行を進めます。比較データは判断根拠として維持します。

## 採用判断と移行順

split-v1 採用後の各例で、同一入力に対する待機位置、提示した判断材料、終了値、更新回数を比較します。説明だけの変更と分岐追加を分け、手編集したファイル数、AI が読んだ量、図から戻り先を特定できたか、配布サイズの変化を記録します。経路の相違、承認前の更新、二重実行、工程の誤対応があれば該当例の移行を保留します。可読性と保守性の評価は今回の採用判断では未取得のため、後続例で得た事実を記録します。

2026-12-31 の Phase 8 は P00004 から開始しました。P00004 の既存 split-v1 定義では工程・分岐・識別子を変えず、Markdown の不要な文頭表現4か所を整えました。続けて P00005 の既存 split-v1 定義にも同じ種類の文面修正を行いました。両定義の BPMN、ID、front matter、process_mining は変更していません。

P00005 の旧定義は Git commit `23a7348` にある Markdown でした。埋め込み BPMN XML を抽出して検証し、split-v1 の XML と要素14件を比較しました。ID、型、名前、接続元・先、既定経路は一致し、条件式だけが旧 `detailRequested and detailReady` から `draft.runDetail == true` に変わっています。split-v1 の draft 指示は詳細検討の依頼・問いと資料の範囲・指定モデルの利用可否をこの Boolean に集約します。現行 CLI は旧 P00005 Markdown を直接実行できないため、旧版の実行結果までは照合できません。現行 split-run では詳細検討なしが draft → present、ありは draft → analyze → present で完了し、同じ入力の模擬 plan を返しました。変更後の worktree 全体の `npm test` は64件成功です。

P00006 について、commit 23a7348 の旧 Markdown と現在の親・4子の split 定義を静的に照合しました。5定義の BPMN 要素、ID、名称、接続フロー、タスク指示、完了条件が保たれ、親の4分岐も同じ条件値と default flow を使っています。旧条件式の view は、split-v1 では工程出力の完全修飾参照になっています。P00006 の現行定義を使い、README.md の readability と SKILL.md の整合性・起動条件・手順を、2つの split-run で全4枝実行しました。README と SKILL の記述に軽微な指摘を各1点認めましたが、定義や対象文書は変更していません。旧 commit と導入済み markdown-v2 skill には実行 runner がなく、同一入力の旧 runtime 出力は比較できません。P00006 は静的な旧形式照合と現行実行まで確認し、旧 runner による結果比較は未確認です。

P00003 の旧 Markdown と current split definition は、要素 ID・名称・接続フローを維持し、分岐参照を task / userTask の出力へ明示化しています。P00003 の split-run では draft scope が draft-ready まで完了しました。delivery scope は窓口未特定の案内を付けて User Task に到達し、実際の送付を待つ状態になりました。これは人の送付判断で止まる経路の確認であり、送付や外部通信は行っていません。旧 runner は再現できないため旧出力との比較は未確認です。P00003 の process-mining 資料にある実送付経路の確認は引き続き未完了です。

P00001 は旧定義との静的比較で、既存の子 -00001〜-00003 の BPMN 要素・ID・名称・接続が一致し、現行の親には初回配布準備の -00004 が拡張されていることを確認しました。明示した模擬入力で親から -00001 へ進み、子の3 task を経て企画確認の User Task で待機しました。入力が子へ渡ること、User Task の出力契約が scope と name であること、next 再読込後も応答 ID と待機位置が維持されることを確認しました。historical example に基づく模擬 run であり、回答や製品選択は入力していません。run 9822e6b5-96dd-4ce8-9e7f-4373a8df97ac の state は /private/tmp/miku-bpmn-p00001-resume-input2-runs にあります。子の残りと後続3 child、旧 runner との同一入力比較は未確認です。

P00101 の旧 Markdown XML と現行 BPMN は、Process ID・名前、既存要素 ID、名称、接続を保っています。現行定義には update 側の事前確認結果を表す flow-07-update と flow-08-update が増え、条件式は operation と該当 task の preflight 出力を完全修飾参照します。mock run では create / update の preflight-ok がともに承認 User Task で待機し、next 再読込後も response ID が維持されました。create / update の up-to-date は両方 no-change で終了しました。モック Issue とハンドオフのみを使い、承認回答と適用 task は実行せず、GitHub への照会・変更はありません。4 run の state は /private/tmp/miku-bpmn-p00101-resume-20261231-runs にあります。旧 runner との同一入力比較は未確認です。

P00007 の旧 Markdown XML と現行 BPMN は要素24件で、ID・名称・接続に追加・削除はありません。公開ルートの2 flow に target.manualRequired == true/false の条件が加わりました。mock run では版数・タグ・PR head の一致を確認する形で値を渡し、merge と tag evidence はすべて模擬値にしました。manualRequired=true は manual User Task、false は publish Task で待機しました。再読込後もそれぞれ同じ応答 ID と待機位置です。PR、タグ、公開、remote、ローカル branch の実操作はありません。run state は /private/tmp/miku-bpmn-p00007-resume-20261231-runs にあります。旧 runner の実行比較は未確認です。

P00002 の親と子5件を旧 Markdown XML と現行 BPMN で照合しました。親、-00002、-00003、-00005 は要素 ID・名前・接続が一致し、-00001 は task-03 の名前だけを明確化しています。-00004 は Release 状態が API で読めない場合の gateway、User Task と3 flow を追加し、手動公開条件も input.manualRelease に明示しました。子 -00004 の mock run では、期待タグと merge commit の一致後、公開状態が読めず報告がタグ作成までの場合だけ Release 公開状態を一度尋ねる User Task に到達しました。next 再読込後も response ID は同じです。GitHub API、remote、公開操作は行っていません。run state は /private/tmp/miku-bpmn-p00002-release-check-20261231-runs にあります。旧 runner による直接比較は未確認です。

P00201 は旧 XML と現行 BPMN の要素15件で ID・名前・接続が一致し、更新有無の条件式だけが task-01 の完全修飾出力を参照します。mock run の no-update と inconclusive はそれぞれ対応する終了点で finished です。updates-found は模擬変更と配布検査結果を渡し、Task-02 後で scope_complete となりました。P00002 の Call Activity に入る前で止めており、ファイル更新・bundle build・外部アクセスはありません。run state は /private/tmp/miku-bpmn-p00201-resume-20261231-runs にあります。旧 runner による同一入力比較は未確認です。

Phase 8 の移行順で P00004、P00005、P00006、P00003、P00001、P00101、P00007、P00002、P00201 の静的比較と現行側の代表 run 確認を完了しました。旧 runner が対象 commit と導入済み skill にないため、同一入力による旧形式の直接実行比較は未確認です。展開 ZIP を Node.js 26.12.1 だけで追加検査し、一覧9件の一意性と定義・process-mining 参照先、BPMN 22件すべての `mermaid --check` を確認しました。ZIP の CLI で P00003 を mock start し、`next` 後も同じ response ID と User Task 待機位置が保たれました（run `a2058731-c022-4e19-9db0-b9c8a7788fd3`、response `bebbb350-d71f-4988-a244-553708757f37`）。Node.js 22 の確認は標準 GitHub Actions で行う方針です。直近の `devel` push run は Node.js 22/24 の test、CLI/ZIP build、ZIP verify が両方成功しました（[Actions run 52941481473](https://github.com/igapyon/miku-bpmn-skills/actions/runs/52941481473)、SHA `5da6a37c54a7b70a1bcda668aff394b752d24a1f`）。現在の `devel-tiga1231seb` に run はなく、現作業の CI 結果は未確認です。

一時コピーで CLI と配布 ZIP を再生成し、`scripts/verify-skill-bundle.sh` が成功しました。同梱 BPMN 22定義・split 2定義の検査、P90013 の5経路、P00004 と P00005 の詳細検討あり・なしの4経路を、展開した ZIP の CLI で確認しました。4経路はすべて期待した工程を通り完了しました。検証は Node.js 26.12.1 で行い、既存の project root bundle は上書きしていません。Node.js 22 の CI 結果は、現在の作業ブランチを含む Actions run で確認します。

1. P00004（基本）、P00005（条件分岐）、P00006（AI 作業）
2. P00003（人の関与）、P00001（複数工程）、P00101（外部操作）
3. P00007（リリース）、P00002（親子）、P00201（同梱更新と呼び出し）

各例で旧 BPMN/XML と現行構造を照合し、現行側の代表 mock run を記録する。旧 runner が使えず旧版の直接実行結果を得られない場合は、理由を明記して runtime 比較は未確認として扱う。呼び出し元と先の組み合わせも確認する。README、SKILL.md、一覧生成、配布 ZIP、開発資料を同期する。問題が出た例は移行を保留し、実行中の記録を別形式へ自動変換しない。
