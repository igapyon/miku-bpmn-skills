# 分割プロセス定義

同じ基底名で .bpmn と .md を置きます。Markdown の先頭に
`<!-- miku-bpmn: split-v1 -->` を置きます。front matter がある場合はその直後に置きます。BPMN の process ID が基底名になります。
Service Task を含む場合は .mjs に対応する宣言を置きます。
.mmd は BPMN から生成する閲覧用ファイルです。

工程と辺は XML の ID で識別します。Markdown の見出しでは
`[miku:bpmn:serviceTask:Read]`、注記では
`<!-- miku:anchor FlowRevise -->` を使います。JavaScript では
`// miku:anchor Read` を対応する処理の前に置きます。
Mermaid のソースには生成時に `%% miku:anchor Read` が入ります。

以下のコマンドは、この Skill のディレクトリ（`SKILL.md` がある場所）で実行します。

```sh
node scripts/miku-bpmn.mjs check examples/split/P90013/P90013-00000.bpmn
node scripts/miku-bpmn.mjs mermaid examples/split/P90013/P90013-00000.bpmn
node scripts/miku-bpmn.mjs locate examples/split/P90013/P90013-00000.mjs --id Read
```

`mermaid --check` で生成差分を確認できます。locate は `--line` でも参照できます。
## split-v1 の実行範囲

各 Process の開始イベントは1つです。終了イベントは複数置けます。開始から各工程に到達でき、各工程からいずれかの終了に到達できるようにします。終了の出辺は0本、排他ゲートウェイと終了を除く各要素の出辺は1本です。

| 要素 | split-run での役割 |
| --- | --- |
| Task | 呼び出し側のエージェントが Markdown の指示に従って作業し、結果を CLI に返す |
| User Task | 人が回答または操作し、呼び出し側がその結果を CLI に返す |
| Service Task | 信頼できるローカルコードに対して呼び出し側が `--allow-handlers` を指定すると、CLI が対応する JavaScript を実行する |
| Call Activity | 子 Process を呼び出し、終了位置と結果を親に返す |
| Exclusive Gateway | 条件による経路選択、または無条件の1本への合流 |

次の指定を含む定義は、`split-run start` と `split-check` が要素の ID を示して拒否します。`check` と `mermaid` は閲覧用の図も扱うため、拒否しません。

- 繰り返しと多重インスタンス、補償のマーカー、1 以外の startQuantity と completionQuantity
- タイマー、エラーなどのイベント定義
- 排他ゲートウェイ以外から出る矢印の条件と既定経路
- 同じファイル内の2つ目の Process

工程 ID の `input` は、プロセスの入力を参照する名前として予約しています。

埋め込み Sub-Process と Parallel Gateway は split-run の実行対象外です。markdown-v2 のステップ実行では埋め込み工程を扱えます。XML の読み取りや図の表示だけでは実行可否を判定できません。

## P90013 を実行する

新しい作業ディレクトリで模擬ファイルを初期化します。以下の例は同じシェルで順に実行し、RUN_ID と RESPONSE_ID を直前の出力の runId と next.responseId に置き換えます。

```sh
work=$(mktemp -d)
printf '%s\n' '{"version":"1.2.3"}' > "$work/version.json"
```

```sh
node scripts/miku-bpmn.mjs split-run start examples/split/P90013/P90013-00000.bpmn --run-dir "$work/runs" --work-dir "$work"
node scripts/miku-bpmn.mjs split-run next RUN_ID --run-dir "$work/runs"
node scripts/miku-bpmn.mjs split-run respond RUN_ID RESPONSE_ID --allow-handlers --run-dir "$work/runs"
node scripts/miku-bpmn.mjs split-run respond RUN_ID RESPONSE_ID --value '{"proposed":"1.2.4","reason":"模擬修正"}' --run-dir "$work/runs"
node scripts/miku-bpmn.mjs split-run respond RUN_ID RESPONSE_ID --value 承認 --run-dir "$work/runs"
node scripts/miku-bpmn.mjs split-run respond RUN_ID RESPONSE_ID --allow-handlers --run-dir "$work/runs"
```

各操作では直前に示された応答 ID を使います。最後に `"$work/version.json"` の版数が `1.2.4` になったことを確認します。再検討を返すと提案に戻り、
中止を返すと Cancelled に到達します。next は保存済みの待機位置と入力を表示します。
--allow-handlers は読取・更新工程で個別モジュールに Node.js の権限を与えます。
ローカルで内容を確認した定義に対して使ってください。

[親定義の見本](../examples/split/P90013/P90013-00001.bpmn) を指定すると、
目的の確認、子プロセスでの版数更新、親での結果報告の順に進みます。
子を中止したときも親に戻り、報告工程で子の終了位置を確認できます。

Call Activity の calledElement には、子の process ID を指定します。別ディレクトリに置く場合は下記の BPMN import を使います。
呼び出し時点の親の結果を子の inputs.input に渡します。子の終了位置と結果は
親の Call Activity ID に対応する値として受け取れます。子で待っている場合も
同じ run ID で再開します。親子いずれかの定義が変更された場合は再開を停止します。

CLI の実行結果には `version` と `revision` も表示します。version は保存 state の形式版、revision は成功した保存ごとに増える番号です。`next` と `history` の読み取りでは増えません。version がない旧 state は読み込み時に現行版として扱い、次に state を保存する操作で version と revision を記録します。event を持たない旧 state の `history` も読み込み時に順序と訪問回数を補います。未対応の version は変更せず拒否します。history event には全体順の `sequence`、同じ工程・辺を通った回数 `visit`、実行に使った入力と出力を記録します。User Task では CLI の `--value` に渡した 文字列（構造化回答では JSON）を `rawResponse` として保存し、正規化後の `outputs` と分けます。`rawResponse` は利用者の自然文対話ログを保持しません。再検討で同じ工程に戻ったときは visit が増え、外部操作の開始・照合・完了は同じ visit にまとまります。親子呼び出しと復帰にも対応する入力・結果を残します。

## 工程の入出力契約

Markdown の工程見出し配下の miku ブロックに入出力を書けます。
以下は提案工程の例です。

```miku
bindings: {current: Read.current}
input_schema:
  type: object
  properties:
    current: {type: string}
  required: [current]
output_schema:
  type: object
  properties:
    proposed: {type: string}
    reason: {type: string, minLength: 1}
  required: [proposed, reason]
  additionalProperties: false
```

bindings は実行済み工程の ID と出力名で値を選びます。宣言を省略すると
それまでの結果を渡します。input_schema と output_schema は JSON Schema です。
入力は工程を提示する時点で検査します。回答の出力が契約に違反した場合は
同じ応答 ID で訂正できます。Call Activity のマッピング結果は子の input に
渡り、戻り値は子の終了キーと結果を含むオブジェクトです。

User Task の `output_schema` に `enum` を置き、同じ miku ブロックに
`enums` で正規コードから表示ラベルへの対応を記せます。対応表のコードと `output_schema` の `enum` は同じ集合にします。入力でコードかラベルを受け取り、保存する event と後続工程には正規コードを渡します。対応表にない値、曖昧なラベル、出力 schema と異なるコードは拒否し、同じ response ID で回答を直せます。

```miku
output_schema:
  type: object
  properties:
    color: {type: string, enum: [red, blue, green]}
  required: [color]
enums:
  color: {red: 赤, blue: 青, green: 緑}
```

## 外部操作の結果照合

ファイル更新などの作用がある Service Task は miku ブロックに
`effect: external` を宣言し、.mjs の `handlers` と `reconcilers` に同じ工程 ID を登録します。
CLI は処理の開始前に実行 ID を保存します。処理の途中でエラーになった場合、
`next` に `reconcile_required` が出ます。元の処理は止めたまま、同じ応答 ID を使います。

```sh
node scripts/miku-bpmn.mjs split-run reconcile RUN_ID RESPONSE_ID --allow-handlers --run-dir "$work/runs"
```

照合関数は保存済みの実行 ID を受け取り、確かめた結果を返します。
`{status: "applied", outputs: {...}}` は出力を検証して次へ進みます。
`{status: "not-applied"}` は、対象の外部操作が適用されていないと確実に判定できる場合にだけ返します。新しい応答 ID で同じ工程の実行待ちに戻り、次の実行には新しい実行 ID が付きます。
`{status: "unknown"}` では待機を保持します。照合関数を読み取り専用に実装し、
対象システムで結果が確認できない場合は unknown を返します。

強制終了で .lock が残った場合は、その run を使用するプロセスがいないことを確かめ、
該当 run の .lock だけを取り除いてから next で待機位置を確認します。

## 同梱例 P00004

[仕様を検討する](../examples/bpmn/P00004/P00004-00000.md)
は分割形式で実行できます。split-run start にその隣の .bpmn を指定します。
最初の工程は draft と Boolean の runDetail を返し、詳細検討の依頼と条件が
揃っていれば指定モデルの工程に進みます。どちらの経路も仕様案を返して完了します。
mjs を伴わない例です。

条件付きの排他ゲートウェイでは、工程の出力または input の項目を真偽値または文字列と
比較します。比較式は `工程ID.出力名 == true` や
`工程ID.出力名 == "00001"` の形で、型を揃えます。
引用符内には半角英数字、アンダースコア、ハイフン、ピリオドを使えます。
たとえば `Read.current == "1.2.3"` は版数が `1.2.3` のときだけ一致します。
複数の比較は半角空白を含む ` and ` で結合できます。例えば
`input.ready == true and Read.current == "1.2.3"` は両方が成立したときだけ一致します。
同じ条件の重複は定義の読み込み時に拒否され、実行時に複数の枝が一致するとエラーになります。
一致が0件の場合だけ、BPMN の default で指定した条件なしの辺を通ります。
既定経路もなければエラーです。比較時に参照値が欠けていたり型が違ったりすると、既定経路へ進まずエラーになります。
合流ゲートウェイの出辺が1本で条件がなければその辺へ進みます。
P90013 の承認・再検討・中止の記法も使えます。

[P00005 修正対応を計画する](../examples/bpmn/P00005/P00005-00000.md)
では、詳細検討の条件が揃う場合に指定モデルの工程を通ります。
[P00006 レビューする](../examples/bpmn/P00006/P00006-00000.md)
では、対象と観点を整理し、選択した順に子プロセスを呼びます。
各子の完了後は親の観点選択に戻り、残りがなければ集約結果を返します。

## 利用者の回答と実行範囲

[P00003 改善要望を伝える](../examples/bpmn/P00003/P00003-00000.md)
では文案までの経路と、利用者が送付して結果を報告する経路を扱います。
送った場合の回答例は `--value '{"decision":"sent","evidence":"受付番号"}'` です。
未送付を確認して再試行を選んだ場合は `retry` とその根拠を返します。
結果が不明で確認中の場合は回答を確定せず、同じ工程で待ちます。

[P00001 Agent Skill の新規作成](../examples/bpmn/P00001/P00001-00000.md)
の企画と名前の確認では、企画だけ確定した時点で
`--partial --value '{"scope":"確認済みの初版範囲"}'` として保存できます。
`next` の `partial` に確認済みの項目が出ます。新しい応答 ID で
`--value '{"name":"採用名"}'` を返すと、両方が揃ったところで進みます。
部分回答は出力契約を持つ User Task で使えます。
部分回答では、渡した項目の型と値を検査します。`required` と、`if` / `then`、`anyOf` など項目の組み合わせによる条件は、回答を完了するときに検査します。

親プロセスの途中までを依頼されたときは、開始時に
`--stop-after P00001-00000-call-00003` のように親の Call Activity ID を指定します。
指定した子の結果を回収したところで `scope_complete` になります。

## Issue 操作の承認

[P00101 の分割定義](../examples/bpmn/P00101/P00101-00000.md)
では、作成・更新の判定と各操作の事前確認を別の工程として保持します。
複数の条件は BPMN で `and` でつなげます。左から判定するため、
作成と判定された場合だけ作成案の事前確認結果を読めます。
複数の経路に同時に一致した場合は対象ゲートウェイで止まります。

操作と変更内容をレビューして提示した後、利用者が別メッセージで実際に送った
`approve` または `miku-scm approve` を、構造化回答の `approval` に入れます。
修正依頼は元の作成案または更新案に戻し、再度レビューと承認を行います。
適用工程では、そのレビューの handoff と SHA-256、承認文字列を
miku-scm に渡し、Issue 番号と URL、反映の根拠を確認します。
分割 CLI は手順の状態を管理します。GitHub への操作と結果照合は
miku-scm の手順を使います。

## リリースの照合と途中終了

[P00007 版数付きソフトウェアをリリースする](../examples/bpmn/P00007/P00007-00000.md)
では PR のマージ報告を受けてから、人の公開操作が必要かを判定します。
どちらの経路でも、タグと公開版を照合したあとで次の作業ブランチに進みます。

miku ブロックの `equals_inputs: {tagCommit: expectedCommit}` は出力の tagCommit が
今回の工程に渡された expectedCommit と同じ値であることを要求します。
値は文字列・数値・真偽値を比較します。P00007 では PR の head、タグの参照先、
公開版に使います。CLI は回答値を照合するため、外部で確認した根拠は作業者が入力します。

公開確認までを依頼された場合は開始時に
`--stop-after P00007-00000-verify` を指定できます。確認結果を保存し、
次のブランチ作成工程へ進む前に `scope_complete` を返します。

## miku-soft のリリース

[P00002 の分割定義](../examples/bpmn/P00002/P00002-00000.md)
は、版数と ZIP の準備、Draft PR の作成、利用者によるレビューとマージ、
タグと公開状態の確認、次の作業ブランチの確認を、5つの子定義で進めます。

手動の Release 公開を明示的に依頼され、利用者の操作が残っている場合は、
開始時に `--inputs '{"manualRelease":true}'` を指定します。
通常はタグと Release の状態を確認する経路です。期待タグと参照先は
準備・マージ工程から引き継ぎます。公開状態の追加質問が必要な場合は、
その回答を受け取る User Task で待機します。

配布 ZIP の確認までなら、開始時に
`--stop-after P00002-00001#P00002-00001-task-04` を指定します。
指定した子工程の結果を保存し、コミット工程の前で `scope_complete` を返します。
子にある工程の指定は `プロセスID#工程ID`、親にある工程は工程 ID だけでも指定できます。
実際の Git 操作は各工程の miku-scm 手順に従います。

## 別ディレクトリの子定義

[P00201](../examples/bpmn/P00201/P00201-00000.md)
は、更新があり配布物を確認できた場合に、隣のディレクトリにある
P00002 を BPMN import で呼び出します。同梱例のルートを明示して開始します。

```sh
node scripts/miku-bpmn.mjs split-run start \
  examples/bpmn/P00201/P00201-00000.bpmn \
  --definition-root examples/bpmn \
  --run-dir /tmp/p00201-runs
```

--definition-root の指定がなければ開始定義のディレクトリを使います。
import には子の .bpmn への相対パスと名前空間を記載します。CLI は
呼び出し先の ID と名前空間が一致し、定義が指定ルート内にあることを確認します。
ルートと定義一覧は実行記録に保持するため、next と respond では同じ
--run-dir を指定します。更新確認までの依頼には
`--stop-after P00201-00000-task-01` を追加します。

## 配布前の一括検査

`check FILE.bpmn` は個別の定義とアンカーなどの対応を検査します。
実行時の経路や子の読み込みまで確認するには `split-check DIR` を使います。
これは `split-run start` と同じ定義ツリーの検査に加えて、図との一致も確認します。

split-check に定義のディレクトリを指定すると、子ディレクトリを含む
分割定義を読み込みます。BPMN、本文、図の対応、図の鮮度、子の参照、
工程の到達性と終了までの経路を調べます。問題があれば対象ファイルと
理由をまとめて報告し、異常終了します。検査中に個別の .mjs は実行しません。

    node scripts/miku-bpmn.mjs split-check examples/bpmn
    node scripts/miku-bpmn.mjs split-check examples/split

配布 ZIP のビルドでは、収録予定の CLI とファイルだけを使って
同梱例と P90013 を検査してから ZIP にします。外部のサービスや Git 操作の
確認は各プロセスの実行で行います。

## アンカーをソースの位置から探す

locate は各ファイルの開始行・列、終了行・列を返します。行と列は 1 から始まります。
--line で現在のソース行を指定できます。同じ行で二つ以上の XML 要素が候補になる
場合は --column で絞ります。XML で要素が入れ子になっているときは内側を選ぶので、
条件式の行から親の sequenceFlow のアンカーを引けます。

Markdown の範囲は見出しまたはアンカー注記から次の見出しまたは注記までです。
Mermaid はコメントと直後の図の行に対応します。JavaScript はアンカーコメントから
直後の名前付き関数の閉じ括弧までを返します。関数本体の行からも工程を引けます。
アンカーコメントはトップレベルの関数宣言の直前に置き、その関数を
export const handlers のオブジェクトに工程 ID をキーとして登録します。
ID と関数名が異なる場合は、たとえば {"read-version": readVersion} と書けます。
構文、コメント、登録の照合は静的に行い、文字列やブロックコメントの中の
擬似アンカーは無視します。
生成図を編集した場合は BPMN から再生成してから位置を検索します。

    node scripts/miku-bpmn.mjs locate FILE.bpmn --line 11 --column 9
    node scripts/miku-bpmn.mjs locate FILE.mjs --id Read

## 別セッションで再開する

run ID と run ディレクトリを引き継ぎ、split-run next を実行します。
calls には現在の工程に至るまでに入った Call Activity が外側から順に出ます。
next の instruction は現在の Markdown 工程の指示、source は元の位置です。
inputs には工程に渡す値、outputSchema には必要な回答の形、enums には User Task の正規コードと表示ラベル、
equalsInputs には出力を照合する入力が出ます。部分回答は partial に残ります。
同じ待機中に next を繰り返しても応答 ID と回答内容は変わりません。

照合待ちの場合も、同じ出力で対象工程と、照合に必要な入力と実行 ID を確認できます。

引き継ぎをファイルで渡す場合は、まだ存在しないパスを指定します。

    node scripts/miku-bpmn.mjs split-run next RUN_ID --run-dir RUN_DIR --handoff /tmp/miku-bpmn-handoff.json

ファイルには run ID、run ディレクトリ、現在の待機情報を JSON で保存します。
指定したファイルは上書きせず、所有者だけが読み書きできる権限で作ります。
実行状態は run ディレクトリに残ります。引き継いだ側はファイルだけを指定して
保存済みの run を開けます。

    node scripts/miku-bpmn.mjs split-run resume /tmp/miku-bpmn-handoff.json

resume は実行状態を読み、現在の応答 ID と次の工程を返します。保存時から
状態が変わっていれば handoff.stale が true になります。保存ファイルに
記録された回答や入力を再適用する操作は行いません。続行には出力された
run ID、run ディレクトリ、現在の応答 ID を使います。

同じ工程に戻っても、再検討前の応答 ID は失効します。保存時と同じ工程で
`handoff.stale` が `true` の場合、`handoff.changedInputs` に追加・削除・変更された
入力の名前が並びます。保存ファイルの `next.inputs` と再開結果の `next.inputs` を比べ、
利用者に変更点と今回の判断材料を示します。入力が同じで一覧が空の場合も、新しい回答を受け取ります。

### P90013 で再検討後に表示する例

模擬ファイルの現在値は 1.2.3、最初の提案は 1.2.4 です。初回の理由は「引き継ぎ後の模擬更新を確認するため」です。
再開した CLI の JSON を読んだエージェントが、次のように利用者へ伝えます。

| 変更された入力名 | 確認の案内例 |
| --- | --- |
| `["proposed"]` | 現在は 1.2.3 です。前回の提案は 1.2.4、今回の提案は **1.2.5** です。引き継ぎ後の模擬更新を確認するためです。1.2.5 への更新を承認しますか？　承認・再検討・中止から選んでください。 |
| `["proposed", "reason"]` | 現在は 1.2.3 です。前回は引き継ぎ後の模擬更新を確認するために 1.2.4 を提案しました。今回は再検討で見つかった修正も含めるため、**1.2.5** を提案します。1.2.5 への更新を承認しますか？　承認・再検討・中止から選んでください。 |
| `[]` | 現在は 1.2.3 です。再検討後も提案は **1.2.4** で、理由も同じく引き継ぎ後の模擬更新を確認するためです。改めて 1.2.4 への更新を承認しますか？　承認・再検討・中止から選んでください。 |

同じ応答 ID を再度読み取った場合は、表示済みの質問を繰り返す必要はありません。
再検討で応答 ID が変わった場合は、今回の提案に対する回答を受け取ってから、その ID で応答します。

## 同梱例を ID で開始する

同梱例は BPMN ファイルのパスを調べずに、プロセス ID で開始できます。
P00004 のような短い番号は、その親定義 P00004-00000 を選びます。
P90013-00001 のように定義を指定することもできます。

    node scripts/miku-bpmn.mjs split-run start P00201 --run-dir /tmp/p00201-runs
    node scripts/miku-bpmn.mjs split-run start P00004 --run-dir /tmp/p00004-runs

同梱例を ID で
開始した場合は一覧のルートを使うので、別ディレクトリの子も参照できます。
独自の定義は --definition-root を指定し、その直下または P00004 のような
グループ別ディレクトリに配置します。候補が複数ある場合は .bpmn のパスを指定します。

## 実行履歴を見る

    node scripts/miku-bpmn.mjs split-run history RUN_ID --run-dir RUN_DIR

events は保存された操作を番号順に返します。同じ工程を再訪した場合は、
同じキーが別の番号で現れます。User Task の再訪で部分回答から始める場合、
最初の部分回答で visit が増え、続く部分回答と回答完了は同じ visit を使います。
旧記録で再訪が前回と同じ番号になっていた場合は読み込み時に補正し、history だけでは保存ファイルを書き換えません。
Mermaid の回数もこの visit を使うため、外部処理の再試行は新しい開始ごとに数えます。親から子への移動、復帰、通過した矢印、
部分回答の項目名、外部操作の開始と照合、終了位置を確認できます。
JSON には保存されたイベントの inputs、outputs と、User Task の回答や部分回答の rawResponse が含まれる場合があります。
rawResponse は CLI に渡した値です。共有する場合は、これらの項目に含まれる内容を確認してください。
経路だけを表示する場合は、工程・辺のキー、順序、訪問回数など必要な項目を選んで使います。

古い実行記録では、その時点で
保存していた工程と矢印を legacy と表示します。履歴は定義を編集した後も
参照できます。実行の続行には next または resume を使います。

同じ履歴を Mermaid で見るには --mermaid を追加します。現在位置を黄、
通過した工程と矢印を青で表示し、複数回実行された工程には回数を添えます。

    node scripts/miku-bpmn.mjs split-run history RUN_ID --run-dir RUN_DIR --mermaid > /tmp/run-history.mmd

既定では現在のプロセスを表示します。子で待機中に親を指定すると、呼び出し元を強調します。
終了して親へ戻った後に子の経路を
見たい場合は --process P90013-00000 のように完全なプロセス ID を指定します。
図は標準出力に出し、元の .mmd と実行記録は更新しません。実行開始時と
定義が異なる場合は、経路と図の対応を保てないため図の生成を停止します。
その場合も JSON の履歴は参照できます。

### 経路を決められない結果

工程の結果を受理した後で、一致する分岐がない、子の入力が契約に合わないなどの問題が見つかると、CLI は結果を保存して `split_route_failed` で終了します。`next` の status は `route_failed` になり、`next.outputs` に保存した結果、`next.reason` に理由が入ります。

Task と User Task では、同じ応答 ID で訂正した結果を `respond` に渡せます。Service Task の処理は再実行しません。保存された結果を確認し、定義か処理を直して新しい run を開始します。

### split-run のエラー形式

`split-run start`、`next`、`history`、`respond`、`reconcile` に `--json` を指定すると、失敗時の標準エラーに JSON を出力します。成功時の出力と終了コードは従来どおりです。エラーには `code` があり、特定できる場合は `runId`、`step`、`revision` も含みます。入力値やハンドラー例外の原文を含めません。理由の文が必要な場合は `--json` を外して確認します。

| code | 意味 |
| --- | --- |
| split_stale_response | 応答 ID が現在の値と異なる |
| split_reconcile_required | 外部処理が照合待ち |
| split_no_pending_effect | 照合対象の外部処理がない |
| split_reconcile_unknown | 外部処理の結果を確定できない |
| split_finished | 実行が完了済み |
| split_invalid_response | 応答の形式または値を受理できない |
| split_route_failed | 工程の結果に続く経路を決められない。開始直後なら run は作られない |
| split_invalid_inputs | 開始時の入力を受理できない |
| split_invalid_definition | 定義を読み込めない、または対応していない指定がある |
| split_definition_changed | 開始後に定義が変更された |
| split_run_not_found | 指定した保存先に run がない |
| split_locked | 別の処理が run を使用中、または中断後のロックが残っている |
| split_usage | 引数が誤っている、またはその操作で使わないオプションがある |
| split_execution_failed | その他の実行失敗 |

引き継ぎからの `resume` は既存の構文で実行します。保存済みイベントは `split-run history` で確認できます。
