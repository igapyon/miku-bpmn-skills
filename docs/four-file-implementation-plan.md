# Sol 向け実装計画 ー 4拡張子方式

2026-12-31 作成。担当は Sol。[移行計画](four-file-migration-plan.md) の技術作業を以下の順で進める。以下の新形式、関数名、オプションは実装案。チェックは結果を確認してから付ける。

## 最初の作業単位

まず S0〜S3 を実装し、P90013 の本文と生成図、正常時の CLI 出力、不一致の診断例をレビューに出す。これで分離した定義が読めるか判断できる。S4 以降は実行系の変更。既存の同梱例を一括変換しない。実リリース、GitHub 操作、版数更新は試験対象外。

### S0　変更前の状態を固定する

- [ ] リポジトリ直下で git status --short、git diff、git diff --cached と Node.js の版を確認。Node.js 22 以上を使用。作成時点で src/cli.mjs、run.mjs、runtime.mjs、既存資料、試験に作業中の変更があり、src/state-lock.mjs は未追跡。現在の内容を読み、作業中の変更を保持する。HEAD だけを基準に戻さない。
- [ ] [既存実装計画](process-implementation-plan.md)、[試験台本](../tests/README.md)、[Markdown 仕様](../skills/igapyon-miku-bpmn/references/markdown-format.md) を確認。P90013 の新たな使用があれば未使用番号に揃える。依存がなければ npm ci --ignore-scripts。npm test の初期結果と既知の失敗を記録。
- [ ] 新規試験は tests/*.test.mjs に置く。試験データと実行状態を分離し、各試験は独立した一時ディレクトリを使う。

### S1　仕様と見本を先に作る

- [ ] docs/process-file-format.md を作る。新形式の Markdown 冒頭に専用マーカー `<!-- miku-bpmn: split-v1 -->` を置く案を採用。旧構文の並行サポートは任意。マーカー付きで XML が欠けたらエラー。同一工程の埋め込み XML や遷移の重複指定も拒否する。
- [ ] tests/processes/P90013/ に P90013-00000 の4ファイルを置く。基底名、XML process の id、Markdown の process 見出し ID を一致させる。既存の見出し形式を流用し、例として `## 次の版数を提案 [miku:bpmn:task:Propose]` の直下に本文と miku ブロックを書く。Service Task の型を新形式で追加する。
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
- [ ] CLI 案 `locate tests/processes/P90013/P90013-00000.mjs --id Read` と `locate FILE --line N` を全拡張子で提供。結果は正規キーと対応する file:line 一覧。対象外は not-applicable、任意の図が未生成なら not-generated、必須位置の欠落や重複はエラー。生成前にも検査できるよう mermaid は古い図を入力に使わない。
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
node src/cli.mjs check tests/processes/P90013/P90013-00000.bpmn
node src/cli.mjs inspect tests/processes/P90013/P90013-00000.bpmn
node src/cli.mjs mermaid tests/processes/P90013/P90013-00000.bpmn
node src/cli.mjs mermaid tests/processes/P90013/P90013-00000.bpmn --check
npm test
```

### S4　XML から実行し、待機と再開を確かめる

- [ ] src/run.mjs の loadDefinitions でマーカーを識別。既存の短縮 ID 解決を維持。run start P90013 --definition-root tests/processes/P90013 を入口とする。run next と run respond の既存引数を維持し、試験ごとに同じ --run-dir を全操作に渡す。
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

- [ ] P90005 の不正出力を再現。入力と待機位置を失わず、拒否された回答を同じ応答 ID で訂正できること。正常に受理した後の再送とは区別する。
- [ ] 引き継ぎ試行と同様に別セッションから再開。run respond に --outputs を渡すと状態を変えず --value を案内し、正しい値で続行できること。
- [ ] P90006 の「青」から blue への正規化と親子間の出力受け渡しを確認。P90007 の連続する「完了」は封と配置の別工程に対応させる。人に提示した最終文、回答原文、正規化値、工程キーを試験ログで照合し、再読込を再質問に数えない。

### S6　比較、配布、移行

- [ ] 同じ版数例を従来形式でも記述し、入力、モデル、回答順を固定。移行計画の比較項目を両方式で記録。比較できない項目は理由を明記。採用判断前は試験データに留める。
- [ ] 採用後は P00004 から移行計画の順で1例ずつ作業。元の ID、front matter、process_mining、リンクを保持。埋め込み XML を抽出し、機械判定できない自然言語の条件は個別に仕様化してから実行対象にする。旧形式の参照例も回帰試験用に保持。
- [ ] skills/igapyon-miku-bpmn/SKILL.md、references、README、scripts/list-examples.mjs の実際の配置と一覧生成処理を確認。1定義が重複掲載されず、親子の参照が解決することを確認。npm run update:example-list の差分を確認する。
- [ ] npm test、npm run build:cli、npm run build:bundle:zip を実行。scripts/build-skill-bundle-zip.mjs の収録内容を確認し、別の空ディレクトリに展開。Node.js 22 と配布物だけで同梱例の一覧、照合、図生成、模擬実行と再開を確認。個別 mjs は定義の隣から解決し、開発ツリーに依存させない。
- [ ] 変更ごとに git diff --check と新規ファイルを確認。報告には変更ファイル、実行コマンド、成功・失敗・未確認、旧形式との差、次の未完了項目を残す。既存変更と今回の差分を区別する。問題があれば当該例の移行を止め、比較用の資料を残す。
