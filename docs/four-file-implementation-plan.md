# Sol 向け実装計画 ー 4拡張子方式

2026-12-31 作成。担当は Sol。[移行計画](four-file-migration-plan.md) の技術作業を以下の順で進める。以下の新形式、関数名、オプションは実装案。チェックは結果を確認してから付ける。

## 最初の作業単位

まず S0〜S3 を実装し、P90013 の本文と生成図、正常時の CLI 出力、不一致の診断例をレビューに出す。これで分離した定義が読めるか判断できる。S4 以降は実行系の変更。既存の同梱例を一括変換しない。実リリース、GitHub 操作、版数更新は試験対象外。

### S0　変更前の状態を固定する

- [ ] リポジトリ直下で git status --short、git diff、git diff --cached と Node.js の版を確認。Node.js 22 以上を使用。作成時点で src/cli.mjs、run.mjs、runtime.mjs、既存資料、試験に作業中の変更があり、src/state-lock.mjs は未追跡。現在の内容を読み、作業中の変更を保持する。HEAD だけを基準に戻さない。
- [ ] [既存実装計画](process-implementation-plan.md)、[試験台本](https://github.com/igapyon/miku-bpmn/blob/devel/tests/README.md)、[Markdown 仕様](../skills/igapyon-miku-bpmn/references/markdown-format.md) を確認。P90013 の新たな使用があれば未使用番号に揃える。依存がなければ npm ci --ignore-scripts。npm test の初期結果と既知の失敗を記録。
- [ ] 新規試験は tests/*.test.mjs に置く。試験データと実行状態を分離し、各試験は独立した一時ディレクトリを使う。

### S1　仕様と見本を先に作る

- [ ] docs/process-file-format.md を作る。新形式の Markdown 冒頭に専用マーカー `<!-- miku-bpmn: split-v1 -->` を置く案を採用。旧構文の並行サポートは任意。マーカー付きで XML が欠けたらエラー。同一工程の埋め込み XML や遷移の重複指定も拒否する。
- [ ] skills/igapyon-miku-bpmn/examples/split/P90013/ に P90013-00000 の4ファイルを置く。基底名、XML process の id、Markdown の process 見出し ID を一致させる。既存の見出し形式を流用し、例として `## 次の版数を提案 [miku:bpmn:task:Propose]` の直下に本文と miku ブロックを書く。Service Task の型を新形式で追加する。
- [ ] 次表から XML と Markdown を作成する。最初の .mmd は期待図として人が照合し、S3 で生成物に置き換える。.mjs は S5 まで実行しない。試験専用の version.json の初期値は `{"version":"1.2.3"}`。実行ごとに別のコピーを使う。

| XML ID | 要素 | 入力から出力への処理 | 次 |
|---|---|---|---|
| Start | startEvent | なし | Read |
| Read | serviceTask | 模擬ファイルから current を返す | Propose |
| Propose | task | current から proposed と reason を AI が返す | Review |
| Review | userTask | 現行版・提案・理由を提示し decision を得る | Route |
| Route | exclusiveGateway | Review の最新回答で選択 | approve → Write、revise → Propose、cancel → Cancelled |
| Write | serviceTask | current と承認済み proposed で更新し version を返す | Done |
| Done / Cancelled | endEvent 各1個 | completed と version、または cancelled | 終了 |

- [ ] 版数・理由・回答は string。空の理由、数字3成分でない版数、現行以下の提案を拒否。回答は approve、revise、cancel の列挙。表示は承認、再検討、中止。XML の条件式はこの試作では `Review.decision == "approve"` 等の限定文法だけを構文解析する。任意コード評価は禁止。未定義値を中止扱いにしない。3値の網羅と重複を検査する。
- [ ] 経路は XML のみに記載。Markdown は入出力名、型、参照元と本文を持つ。開始・終了・ゲートウェイの本文は省略可。処理を伴う要素は本文必須。人が図から再検討の戻り先を特定できれば完了。

### S1a　相互アンカーの仕様を固定する

新方式の優先事項。下方互換性のための二重実装は不要。以下を S1 の見本、S2 の検査、S3 の生成、S4 の実行記録まで通す。

- [ ] 正規キーは `基底名#要素ID`。大小文字を区別し、新規 ID は英字または下線で始まる英数字・下線・ハイフンの列とする。process 自体は基底名を要素 ID とする。全スコープで同一 XML 内の重複を拒否。改名や並べ替えで ID を振り直さない。Call Activity 自身と呼び出し先 process は別キーで相互参照する。
- [ ] 次の表をソース上の位置宣言とする。宣言は各ファイルの同一 ID につき1回。参照は複数可。例中の Read は全て P90013-00000#Read に解決する。

| ファイル | 宣言例 | 範囲と規則 |
|---|---|---|
| bpmn | `<bpmn:serviceTask id="Read" name="版数取得"/>` | 全要素の基準。sequenceFlow 自身にも ID を付ける。sourceRef 等は参照 |
| md | `## 版数取得 [miku:bpmn:serviceTask:Read]` | 対応見出しから次の同等以上の見出しまで。見出しのないイベント・分岐・辺は専用行 `<!-- miku:anchor FlowRevise -->` を説明の直前に置く |
| mmd | `%% miku:anchor Read` | 直後のノード宣言1行に対応。辺も1行ずつ生成し直前に同形式のコメントを付ける。process は flowchart 行に対応 |
| mjs | `// miku:anchor Read` | 直後に `export async function Read(context)` を宣言し、末尾で `export const handlers = { Read, Write };` と登録。JS 識別子にできない ID は安全な関数名にして handlers の文字列キーで対応付ける |

- [ ] XML の process、対象ノード、全辺が md と生成済み mmd に各1回現れること。本文を省略した要素にも注記を置く。mjs は Service Task ごとに必須。人の判断や辺に空関数を作らない。例として FlowRevise は Route から Propose へ戻る辺。md には判断の意味を記し、遷移条件を再定義しない。
- [ ] src/anchors.mjs に位置索引を実装。キーから各ファイルの相対パス、1始まりの開始行と終了行を引き、逆にファイルと行から最も内側の宣言を返す。XML は名前空間、複数行属性、同一行の複数要素に対応し、曖昧なら列指定を要求。Markdown のコード例、JS の文字列内の偽コメントを無視。JS は実行せず構文解析し、必要な依存は配布 CLI に同梱する。行番号は毎回算出し、永続 ID に含めない。
- [ ] CLI 案 `locate skills/igapyon-miku-bpmn/examples/split/P90013/P90013-00000.mjs --id Read` と `locate FILE --line N` を全拡張子で提供。結果は正規キーと対応する file:line 一覧。対象外は not-applicable、任意の図が未生成なら not-generated、必須位置の欠落や重複はエラー。生成前にも検査できるよう mermaid は古い図を入力に使わない。
- [ ] tests/anchors.test.mjs で Read の4方向の往復、FlowRevise の3方向、同名の子 ID、先頭行追加、表示名変更、重複、孤立、型違い、誤った関数登録を確認。S3 で図のコメントと実際の辺の対応も比較。S4 で現在キーと通過した辺のキーをイベントに記録し、同じキーの再訪は実行 ID と訪問番号で区別する。

### S2　読み込みと検証

- [ ] src/process-files.mjs を新設する案。loadProcessFiles(entry, root) で同一ディレクトリの同一基底名を解決。src/run.mjs の realpath と root 境界検査を共有し、各ファイルと子定義にも適用。標準と明示指定の衝突、外部へのシンボリックリンク、循環呼び出しを拒否する。
- [ ] src/bpmn.mjs の readBpmn を利用。checkBpmnAnchors の ID・型・所属照合に加え、XML 側の工程から本文への逆向き照合を実装。src/markdown.mjs の見出しと契約解析を再利用し、既存の順序推定や compileBpmn で XML を上書きしない。
- [ ] 正規化したモデルは processId、開始 ID、ID ごとの型・表示名・本文・契約・所属、各 flow の ID・起点・終点・条件を持つ。moddle の循環参照を持ち込まない。入口は1つ、終了は複数可。到達不能、終端に届かない経路、通常工程の複数出辺、未対応の要素や条件は診断する。正当な戻り経路は許す。
- [ ] src/cli.mjs で check と inspect の .bpmn 入力に対応。既存の検証機能は有用な部分を流用する。静的操作では mjs の存在のみ確認し import しない。診断にファイル名、対象 ID、期待値と実際の値を含め、失敗は非ゼロ終了。
- [ ] tests/process-files.test.mjs で正常系、片側欠落、重複 ID、型違い、所属違い、誤参照、分岐漏れ、ルート逸脱を確認。見出し順を入れ替えても経路が同一であること、トップレベルで例外を投げる mjs でも静的操作が成功することを確認。

### S3　Mermaid を生成する

- [ ] src/mermaid.mjs の純粋関数で S2 のモデルを変換。開始・終了は丸、Task は矩形、分岐は菱形、Call Activity は二重枠。人、AI、自動処理をラベルで区別。XML の name と ID を使用し、表示名の引用符、改行、括弧等をエスケープ。図内 ID は衝突しないよう割り当てる。
- [ ] ノードと辺を安定した順で1回ずつ出す。戻り辺を再帰展開しない。生成コメント、UTF-8、LF、末尾改行を固定。時刻や絶対パスを入れない。通常は隣の .mmd に保存し、既存の手書き図は明示的に退避してから置換。--check は書かずに欠落・差分を非ゼロで報告。
- [ ] tests/mermaid.test.mjs で8ノード、8辺、3つの分岐ラベル、再検討の戻り先、特殊文字、再生成の一致、差分検出を確認。Mermaid 対応ビューアで実際の描画も確認し、未確認ならその旨を記す。

リポジトリ直下からの受け入れ操作案

```sh
node src/cli.mjs check skills/igapyon-miku-bpmn/examples/split/P90013/P90013-00000.bpmn
node src/cli.mjs inspect skills/igapyon-miku-bpmn/examples/split/P90013/P90013-00000.bpmn
node src/cli.mjs mermaid skills/igapyon-miku-bpmn/examples/split/P90013/P90013-00000.bpmn
node src/cli.mjs mermaid skills/igapyon-miku-bpmn/examples/split/P90013/P90013-00000.bpmn --check
npm test
```

### S4　XML から実行し、待機と再開を確かめる

- [ ] src/run.mjs の loadDefinitions でマーカーを識別。既存の短縮 ID 解決を維持。run start P90013 --definition-root skills/igapyon-miku-bpmn/examples/split/P90013 を入口とする。run next と run respond の既存引数を維持し、試験ごとに同じ --run-dir を全操作に渡す。
- [ ] src/runtime.mjs の expand は子工程を列に展開し、子の分岐を制限している。新形式は現在 ID と出辺で進める。既存の契約検証、イベント記録、応答 ID、状態ロックは共有。最初は Read と Write に試験用の代替処理を注入する。
- [ ] 記録に形式版、定義一覧と署名、現在 ID、訪問番号、入出力、呼び出し元と復帰先を含める。署名には親子の md、bpmn、使用する mjs を含め、生成図は除外。非対応の旧記録は変更せず形式差を報告。定義変更時は対象を示して停止する。
- [ ] Review で人を待ち、再検討時は古い承認を無効化。再訪ごとに応答 ID を更新。重複応答と並行更新を拒否。next の反復では副作用を起こさない。自動遷移だけの無限ループを検出する。
- [ ] 単一プロセス合格後に独立の親子試験を追加。calledElement で子を解決し、入力を渡し、子の終了値を親へ戻す。子で待機後にプロセスを再起動し、親の次工程が一度だけ実行されることを確認。未対応の形式間呼び出しは開始前に理由を示す。

### S5　JavaScript を接続する

- [ ] 個別モジュールは named export の handlers に Read と Write を実装。非同期関数に検証済み inputs、試験用の作業先、runId、工程の実行 ID を渡す。戻り値は宣言済み出力だけを持つオブジェクト。経路決定は共通 CLI が担う。
- [ ] 信頼したローカル定義の実行時だけ個別モジュールを読み込む。明示オプション案は --allow-handlers。許可の対象を実行記録と定義署名に結び付ける。動的 import は Node.js の権限で動くことを利用説明に明記。静的検査でコードの安全性を保証しない。
- [ ] Write は承認した値と現在のファイルを照合してから更新。既存の外部作用の begin / reconcile 手順に合わせ、開始記録、同一ディレクトリの一時ファイルから置換、結果照合、完了記録の順。中断時は実行 ID と実ファイルを照合し、不明な結果を自動再試行しない。
- [ ] tests/split-runtime.test.mjs で次表を実施。人の回答は試験入力と実際の対話を区別して記録する。

| ケース | 期待結果 |
|---|---|
| 1.2.4 を承認 | completed、1.2.4、更新1回 |
| 1.2.4 を再検討し 1.3.0 を承認 | 提案2回、最終値だけを1回更新 |
| 中止、未知の回答 | 中止は cancelled、未知は回答待ちを維持。両方更新0回 |
| 待機中の再起動、古い応答の再送 | 待機内容を復元し古い回答を拒否 |
| JS 未許可、関数欠落、出力型違い | 対象を示して停止し後続へ進まない |
| 更新直後に中断、別の値への外部変更 | 前者は照合して二重更新を防ぎ、後者は競合で停止 |
| 図だけ再生成、定義本文の変更 | 前者は再開可能、後者は変更を報告 |

### S5a　過去の試行を新方式で再現する

[実行 UX の試行記録](p9xxxx-execution-ux.md) を参照。旧版と同じファイル形式や内部 API は合格条件にしない。

- [x] P90005 の不正出力で求めた訂正を P90013 の split fixture で再現。入力と待機位置を失わず、拒否された提案を同じ response ID で訂正でき、正常受理後は古い ID を拒否する。
- [x] 別 CLI 呼び出しで再開する。run respond に `--outputs` を渡すと state を変えず `--value` を案内し、同じ response ID のまま正しい値で続行できる。
- [x] P90006 相当の split fixture で「青」から `blue` への正規化、部分回答での正規化、不正値後の state と response ID 維持、親への返却を確認。P90007 相当の split fixture では封と配置の回答を別工程・順序付き event とし、rawResponse と正規化後 outputs を照合する。next の再読込は state を変えず response ID を保つ。
- [x] 独立対話で、実際に人へ提示した最終文と回答原文・正規化値・工程キーを照合する。state の再読込を新しい質問に数えない。P90007 の Place では利用者回答「受取箱」を標準表記 `F2-19/blue/封/受取箱` に組み立て、`P90007-00000#Place` の event と保存値を照合した。利用者の原文は作業記録に、CLI の `rawResponse` と `outputs` は run state に残した。

### S6　比較、配布、移行

- [x] 同じ版数例を従来形式でも記述し、入力、モデル、回答順を固定。移行計画の比較項目を両方式で記録。比較できない項目は理由を明記。採用判断前は試験データに留める。[Phase 7 comparison](four-file-migration-plan.md#phase-7-comparison) に結果と未比較項目を記録しました。
- [x] Phase 8 の移行順に P00004、P00005、P00006、P00003、P00001、P00101、P00007、P00002、P00201 を一例ずつ確認。旧 XML と現行 BPMN の構造差、現行 mock-run の分岐、親子呼び出しの境界を個別記録し、条件の明示化や追加分岐も記録しました。旧 runner での同一入力比較は未確認です。

Phase 8 は2026-12-31に開始し、移行順の P00004 から P00201 まで9例の静的比較と現行側の代表 run 確認を終えました。P00004 と P00005 は Markdown 冒頭表現をそれぞれ4か所整えています。P00005 の旧 XML と新 BPMN は14要素の ID・型・名前・接続・既定経路が一致し、旧2条件を `draft.runDetail` に集約した理由も確認しました。変更後の `npm test` 64件と一時コピーでの CLI/ZIP 再生成・展開検査は Node.js 26.12.1 で成功しました。標準 GitHub Actions では Node.js 22/24 の両 job が test、CLI/ZIP build、ZIP verify まで成功した直近 run がありますが、成功 SHA は devel の `5da6a37c54a7b70a1bcda668aff394b752d24a1f` です。現在の `devel-tiga1231seb` に run はなく、現作業の CI 結果は未確認です。旧 runner がないため旧形式の直接実行比較も未確認です。既存 bundle は保持しています。
P00006 は Phase 8 の次の確認対象として、旧 Markdown と split 定義の静的比較、および現行 split-run による4枝の代表実行を行いました。旧 runner は Git 履歴の対象版と導入済み skill に見つからず、旧版の同一入力結果は未確認です。現行 run は revision 7 と 13 で完了し、npm test はこの作業では実行していません。P00006 の定義・README・SKILL.md は変更していません。

P00003 は旧 BPMN と split 定義の静的比較を行い、現行 CLI で文案のみの終了と delivery の User Task 待機を確認しました。送付先は資料から特定できず、実際の送付結果は未確認です。P00003 の定義と README は変更していません。
P00001 は旧定義との静的比較後、模擬入力を明示した split-run で親から最初の child へ入力を渡し、企画案・名前候補の作成から User Task 待機まで確認しました。next の再読込後も同じ応答 ID と待機位置を保持しました。企画確認への回答は入れていません。run state は /private/tmp/miku-bpmn-p00001-resume-input2-runs にあります。定義・対象 README・SKILL.md は変更せず、旧 runner の実行比較もありません。
P00101 は旧 XML と現行 BPMN の既存 ID・名称・接続を照合し、update 用の preflight 分岐2本が追加されていることを確認しました。mock run で create / update の preflight-ok はともに承認待ち、create / update の up-to-date はともに no-change で終了しました。承認応答と適用は実行せず、GitHub に接続していません。run state は /private/tmp/miku-bpmn-p00101-resume-20261231-runs にあります。
P00007 は旧 BPMN 要素24件の ID・名称・接続が現行でも一致し、公開ルートの manualRequired 条件2本だけが完全修飾参照になっています。mock split-run は手動公開ありなら manual User Task、なしなら publish Task で停止しました。remote、PR、tag、package registry、branch の操作は行っていません。run state は /private/tmp/miku-bpmn-p00007-resume-20261231-runs にあります。
P00002 の親と5子の BPMN を照合しました。親と4子は既存構造が一致し、-00001 は task-03 の名前のみ変更、-00004 は API で Release 状態を読めない場合の User Task 経路を追加しています。mock run は tag / merge commit の整合後に公開状態確認の User Task で待機しました。GitHub へ接続せず、回答と公開も行っていません。run state は /private/tmp/miku-bpmn-p00002-release-check-20261231-runs にあります。
P00201 は旧・現行 XML の15要素を照合し、既存の parent flow と P00002 import を確認しました。mock split-run で no-update と inconclusive の終了、updates-found から Task-02 までを確認し、P00002 呼び出し前で停止しています。ネットワーク、ファイル変更、build、Git 操作はありません。run state は /private/tmp/miku-bpmn-p00201-resume-20261231-runs にあります。

- [x] skills/igapyon-miku-bpmn/SKILL.md、references、README、scripts/list-examples.mjs の実際の配置と一覧生成処理を確認。配布 ZIP の一覧9件は重複せず、P90013 の親子参照が解決し、split-check は同梱22定義とsplit例2定義を検査しました。`npm run update:example-list` 後も README に差分はありません。
- [x] 変更後の `npm test` は64件成功。一時コピーで CLI と配布 ZIP を再生成し、展開版の `scripts/verify-skill-bundle.sh` が成功。同梱 BPMN 22定義・split 2定義の検査、P90013 の5経路、P00004/P00005 の4経路を配布物の CLI で確認しました。Node.js 26.12.1 を使用し、個別 mjs は定義の隣から解決しました。project root の既存 bundle は上書きしていません。さらに展開 ZIP の examples 一覧9件と参照パス、BPMN 22件すべての `mermaid --check` を確認し、P00003 を ZIP の CLI で開始して `next` 後も同じ response ID で待つことを確認しました。
- [ ] 現作業を標準 GitHub Actions で確認。`.github/workflows/test.yml` は Node.js 22/24 で `npm ci`、`npm test`、CLI/ZIP build、ZIP verify を行います。直近の devel run は両 job 成功ですが、現在の `devel-tiga1231seb` には run がなく、現作業の確認は未完了です。
- [x] project root と daybook の `git diff --check` を Phase 8 の記録更新後に実行し、成功を確認。新規ファイル・既存変更は worktree 状態と例ごとの記録で区別しています。報告には変更ファイル、実行結果、未確認事項、旧形式との差を記録しました。
