# miku-bpmn-skills

**miku-bpmn** は、miku-daybook の activity と task を参照して再利用できるプロセスを見つけ、利用者が選んだ順番で生成AIに実行させる Agent Skill です。人の判断が必要な工程では、AIが判断材料を添えて質問し、回答を受けて同じ工程から再開します。

## 合意した出発点

- 最初の提供形態は Agent Skill です。製品名は `miku-bpmn`、呼び出すスキル名は `igapyon-miku-bpmn` です。
- 生成AIが miku-daybook を使って作成した activity から実際の作業の流れを読み、関連する task から目的や完了条件を補って、再利用できるプロセスを見つけます。
- activity と task の検索・読取、実行結果の activity 記録には `igapyon-miku-daybook` スキルを前提とします。
- 用語とプロセスモデルは [BPMN](https://www.omg.org/spec/BPMN/2.0.2/About-BPMN/) を基準にします。モデルは、人が仕事の流れとして読めるものにします。
- 利用者が使うプロセスと順序を指定し、生成AIが実行します。人の判断が必要な工程では、生成AIが判断材料と質問を示し、回答を受けて続行します。
- 外部のBPMNエディタでの編集は、日常の作業手順には含めません。

## プロセスの発見と組み立て

1. **プロセスマイニング（プロセス発見）。** miku-daybook の activity から実際の作業の流れを読み、関連する task があれば目的や完了条件を参照して、別の仕事でも使える作業のまとまりを見つけます。見つけたものは再利用できる Process の候補です。
2. **今回の仕事を親の Process に組み立てる。** 利用者が指定した Process を、親となる上位の Process から Call Activity で順に呼び出す設計です。この親の Process が、今回の仕事のワークフローを表します。生成AIはその順序で作業を進めます。

たとえば親の Process が「共有メモを作る」なら、「決定事項を抽出する」→「共有用に整える」という2つの Process を順に呼び出します。

## 同梱例

- [P00001 — Agent Skill の新規作成](skills/igapyon-miku-bpmn/examples/process-mining/P00001/README.md) は、Skill の構想から初稿レビューまでを題材にします。対応する親・子の BPMN 定義も同梱しています。
- [P00002 — miku-bpmn の GitHub Release](skills/igapyon-miku-bpmn/examples/process-mining/P00002/README.md) は、version increment と commit、Draft PR、human review / merge、Release 公開、sync pull を題材にします。人の UI 操作と miku-scm の検証結果を区別します。
- [P00101 — 同じ目的の GitHub Issue を探して作成または更新する](skills/igapyon-miku-bpmn/examples/process-mining/P00101/README.md) は、重複確認、文案のレビュー、人の承認、GitHub での反映確認を題材にします。
- [P00201 — 同梱外部 Agent Skills を確認し、更新があれば取り込んでリリースする](skills/igapyon-miku-bpmn/examples/process-mining/P00201/README.md) は、同梱更新の判定と取り込みを行い、更新がある場合に P00002 でリリースする例です。

### 後からプロセス発見に使う作業の記録

後から miku-bpmn でプロセス発見の対象にする予定の作業は、開始時から miku-daybook の **Detailed Activity Mode** で記録します。作業の順序や工程間のつながりを後からたどれるよう、意味のある作業のまとまりごとに、使用した入力、実施した操作、判断とその理由、得られた結果、次の工程に渡した成果物を activity に残します。

## 初版で検討すること

Markdown にBPMN XMLとタスク指示をまとめ、必要なときにXMLを `.bpmn` として書き出す案があります。保存形式、BPMNで扱う要素、実行の進捗と再開の記録方法は [TODO.md](TODO.md#これから決めること) で検討します。

## 導入

`igapyon-miku-daybook` は必須です。[miku-daybook の導入手順](https://github.com/igapyon/miku-daybook-skills/blob/devel/README.md#導入)に沿って、先に Codex に配置します。

GitHub Releases の配布 ZIP を展開し、含まれる `skills/igapyon-miku-bpmn/` を Codex のスキル配置先にコピーします。ソースから直接導入する場合は、このリポジトリのルートで次を実行します。

```sh
mkdir -p "${CODEX_HOME:-$HOME/.codex}/skills"
rsync -a skills/igapyon-miku-bpmn/ "${CODEX_HOME:-$HOME/.codex}/skills/igapyon-miku-bpmn/"
```

Codexから `$igapyon-miku-bpmn` を呼び出します。たとえば「この activity から再利用できるプロセスを見つけて」と、対象の記録を指定します。

## 開発

- [SKILL.md](skills/igapyon-miku-bpmn/SKILL.md) がスキル本体です。開発中の初稿で、単体CLIを持たない Skill-only 製品として始めます。
- [TODO.md](TODO.md) に初版の残項目を記録します。リポジトリのバージョンは [package.json](package.json) を正本とし、対応するタグは `v<version>` とします。今回の公開対象は `0.5.0`（タグ `v0.5.0`）です。
- `npm run build:bundle:zip` で `README.md`、`LICENSE`、`skills/igapyon-miku-bpmn/` を含む `bundle/igapyon-miku-bpmn-skills-<version>.zip` を作成します。`v<version>` の GitHub Release を公開すると、Actions がタグと `package.json` の版を照合して ZIP を作り、Release に添付します。
- `workplace/` はローカルの作業用です。Gitには `workplace/.gitkeep` を登録します。ローカルに配置した `.codex/skills/` と macOS の `.DS_Store` もGitの対象外です。
- [miku-soft の共通開発資料](docs/miku-soft-reference.md) を参照できます。

ライセンスは [Apache License 2.0](LICENSE) です。
