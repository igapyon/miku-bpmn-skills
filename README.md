# miku-bpmn-skills

**miku-bpmn** は、miku-daybook の activity と task を参照して再利用できるプロセスを見つけ、利用者が選んだ順番で生成AIに実行させる Agent Skill です。人が担う操作や判断を AI が案内し、報告を受けて必要な結果を確認してから再開します。

## 背景

出発点は、生成 AI と人が一緒に進める身近な作業にも、工程の順序や担当、次へ進む条件がすでにあったことです。たとえば、AI が Draft PR を用意し、人がレビューしてマージし、その結果を AI が確認して後続の作業を進めます。

miku-bpmn は、こうした実際の作業から繰り返し使える手順を見つけ、人が採用した手順を次の仕事で使えるようにします。その実行結果も miku-daybook の activity に残し、定義を見直す材料にします。[第0版の振り返り（Issue #10）](https://github.com/igapyon/miku-bpmn-skills/issues/10)

## 合意した出発点

- 最初の提供形態は Agent Skill です。製品名は `miku-bpmn`、呼び出すスキル名は `igapyon-miku-bpmn` です。
- 生成AIが miku-daybook を使って作成した activity から実際の作業の流れを読み、関連する task から目的や完了条件を補って、再利用できるプロセスを見つけます。
- activity と task の検索・読取、実行結果の activity 記録には `igapyon-miku-daybook` スキルを前提とします。
- 用語とプロセスモデルは [BPMN](https://www.omg.org/spec/BPMN/2.0.2/About-BPMN/) を基準にします。モデルは、人が仕事の流れとして読めるものにします。
- 利用者が使うプロセスと順序を指定し、生成AIが実行します。人の判断が必要な工程では、生成AIが判断材料と質問を示し、回答を受けて続行します。
- 外部のBPMNエディタでの編集は、日常の作業手順には含めません。

## プロセスの発見・実行・見直し

1. **記録から見つける。** miku-daybook の activity から実際の作業の順序、判断、受け渡しを読み、関連する task で目的や完了条件を補います。実際に行ったことと、計画や推定を区別し、根拠を添えて再利用できる Process の候補を示し、利用者が採用したものを定義として保存します。
2. **定義を使って実行する。** 保存済みの Process を指定して実行できます。複数の Process を使う場合は、親 Process の Call Activity から指定の順に呼び出します。人が行う操作や判断は User Task として扱い、希望に応じて一つずつ、または続けて実施できる手順をまとめて案内します。
3. **結果から見直す。** 完了した工程や確認結果、途中で待つ場合は次に必要な操作を activity に残します。完了報告を受け取ったら、後続作業に必要な結果を確認して再開します。定義を見直すときは、実行記録と照らして確かめられた経路と改善点を整理します。

同梱例では、1つの Process を1つの Markdown ファイルに保存します。BPMN XML には工程の順序や分岐、人が操作や判断を担う箇所を記述します。各工程で何を確認し、何を行うかは自然言語で書き、Task ID で XML と対応づけます。Codex は XML の順序と分岐に従いながら、工程内では文章の指示と作業の状況に応じて進めます。

## 同梱例

<!-- BEGIN GENERATED EXAMPLE LIST -->

| 例 | Process 名 | 概要 | 適用範囲 | Process Mining の題材 |
| --- | --- | --- | --- | --- |
| P00001 | [Agent Skill の新規作成](skills/igapyon-miku-bpmn/examples/bpmn/P00001/P00001-00000.md) | 構想と名前を決め、初稿を作成してレビューと修正を行う。 | 新規 Agent Skill の初稿作成 | [miku-bpmn の Agent Skill の立ち上げ](skills/igapyon-miku-bpmn/examples/process-mining/P00001/README.md) |
| P00002 | [miku-soft の GitHub Release](skills/igapyon-miku-bpmn/examples/bpmn/P00002/P00002-00000.md) | 版数を更新して commit し、Draft PR の公開、レビューとマージ、Release 公開、次の作業ブランチ作成へ進む。 | miku-scm の手順を使う miku-soft リポジトリ | [miku-bpmn の GitHub Release](skills/igapyon-miku-bpmn/examples/process-mining/P00002/README.md) |
| P00101 | [同じ目的の GitHub Issue を探して作成または更新する](skills/igapyon-miku-bpmn/examples/bpmn/P00101/P00101-00000.md) | 目的が一致する Issue を探し、承認を受けて既存 Issue を更新するか、新しい Issue を作成する。 | GitHub Issue で追跡する作業 | [miku-bpmn の表示用 BPMN 書き出しの Issue 化](skills/igapyon-miku-bpmn/examples/process-mining/P00101/README.md) |
| P00201 | [同梱外部 Agent Skills を確認し、更新があれば取り込んでリリースする](skills/igapyon-miku-bpmn/examples/bpmn/P00201/P00201-00000.md) | 同梱元を確認し、更新があれば取り込んで配布物を検査し、P00002 でリリースする。 | 外部 Agent Skills を固定コミットで同梱するリポジトリ | [igapyon-agent-skills の同梱外部 Skill の更新](skills/igapyon-miku-bpmn/examples/process-mining/P00201/README.md) |

<!-- END GENERATED EXAMPLE LIST -->

P00002 の実行例には、miku-bpmn v0.5.0 の版数更新、Release 公開の確認、sync pull までの作業があります。P00001 はシミュレーション後に手順を追記しており、その後の再実行は今後の確認事項です。P00101 は Issue の新規作成を根拠とし、更新経路は今後確認します。P00201 は同梱更新の実例から定義を起こした段階です。

### 例の番号

例のディレクトリは `P00001` のように P と5桁の番号で表します。同じ例の BPMN 定義は `P00001-00000.md`、Process Mining 資料は `PM00001-00001-scope.md` のように、共通の5桁を使います。ハイフン以降の5桁は各定義や資料の番号です。

一覧には、各例の `-00000.md` と、その `process_mining` が指す発見資料の front matter を使います。定義側の `id` は例の番号、`name` は Process 名、`summary` は手順の概要、`scope` は適用範囲です。`process_mining` は定義ファイルから発見資料への相対パスです。発見資料の `topic` は題材名として一覧に表示され、`summary` は発見の概要として一覧取得スクリプトの JSON に含まれます。各値は二重引用符で囲んだ1行の文字列で書きます。変更後は `npm run update:example-list` で一覧を更新できます。

以前の同梱例では共通番号が4桁でした。旧接頭辞から新接頭辞への対応は `P0001 → P00001`、`P0002 → P00002`、`P0101 → P00101`、`P0201 → P00201` です。Process Mining の `PM` 接頭辞も同じ番号に対応します。過去の実行記録にある Task ID は、この対応で現在の定義と照合できます。

### 後からプロセス発見に使う作業の記録

後から miku-bpmn でプロセス発見の対象にする予定の作業は、開始時から miku-daybook の **Detailed Activity Mode** で記録します。作業の順序や工程間のつながりを後からたどれるよう、意味のある作業のまとまりごとに、使用した入力、実施した操作、判断とその理由、得られた結果、次の工程に渡した成果物を activity に残します。

## 今後の検討

Markdown の定義から外部ビューアで表示できる `.bpmn` を書き出す機能は今後の検討事項です。その他の検討項目は [TODO.md](TODO.md#これから決めること) にあります。

## 導入

`igapyon-miku-daybook` は必須です。[miku-daybook の導入手順](https://github.com/igapyon/miku-daybook-skills/blob/devel/README.md#導入)に沿って、先に Codex に配置します。

GitHub Releases の配布 ZIP を展開し、含まれる `skills/igapyon-miku-bpmn/` を Codex のスキル配置先にコピーします。ソースから直接導入する場合は、このリポジトリのルートで次を実行します。

```sh
mkdir -p "${CODEX_HOME:-$HOME/.codex}/skills"
rsync -a skills/igapyon-miku-bpmn/ "${CODEX_HOME:-$HOME/.codex}/skills/igapyon-miku-bpmn/"
```

4桁の例番号を含む旧版から更新する場合は、既存のスキルフォルダをスキル配置先の外へ退避してから、新しいフォルダをコピーします。`rsync -a` で上書きすると、名前が変わった旧ファイルが導入先に残ります。

## 使い方

Codex で `$igapyon-miku-bpmn` を呼び出し、目的と対象を伝えます。

- 発見する場合は「この activity から再利用できる Process を見つけて」のように、対象の記録を指定します。
- 保存済みの定義を使う場合は「P00002 をこのリポジトリで実行して」のように、定義と対象を指定します。P00002 は、指定または合意済みの版数更新方法で配布 ZIP の確認・commit・Draft PR 作成まで進めます。人が GitHub でマージと Release 公開を行った後は、結果を照合して次の作業ブランチを作ります。「配布 ZIP の確認まで」のように実行範囲を絞れます。GitHub の操作は、一つずつでもまとめてでも案内を受けられます。

GitHub を扱う同梱例では、手順に沿って `igapyon-miku-scm` も使用します。

## 開発

- [SKILL.md](skills/igapyon-miku-bpmn/SKILL.md) がスキル本体です。Codex で使う Agent Skill として配布しています。
- [TODO.md](TODO.md) に初版の残項目を記録します。リポジトリのバージョンは [package.json](package.json) を正本とし、対応するタグは `v<version>` とします。現在のバージョンは `0.5.3`（タグ `v0.5.3`）です。
- `npm run build:bundle:zip` で `README.md`、`LICENSE`、`skills/igapyon-miku-bpmn/` を含む `bundle/igapyon-miku-bpmn-skills-<version>.zip` を作成します。`v<version>` の GitHub Release を公開すると、Actions がタグと `package.json` の版を照合して ZIP を作り、Release に添付します。
- `workplace/` はローカルの作業用です。Gitには `workplace/.gitkeep` を登録します。ローカルに配置した `.codex/skills/` と macOS の `.DS_Store` もGitの対象外です。
- [miku-soft の共通開発資料](docs/miku-soft-reference.md) を参照できます。

ライセンスは [Apache License 2.0](LICENSE) です。
