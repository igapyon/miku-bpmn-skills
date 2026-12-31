<!-- miku-bpmn: markdown-v2 -->
# 荷札を作成して受取箱へ置く [miku:bpmn:process:P90009-00000]

入力: 注文番号、正の整数の個数
終点: 受取箱
成果: 色付き荷札番号と完了報告

```miku
inputs:
  order: string
  count: integer
outputs:
  label: string
```

## 色付き荷札を発行する [miku:bpmn:subProcess:P90009-00000-task-01]

### 荷札番号を準備する [miku:bpmn:task:P90009-label-task-01]

[miku:ai:compute]

```miku
outputs: {number: string}
summary: "荷札番号 {{number}} を作成しました。"
```
個数を2倍して1を加え、注文番号とハイフンでつなぐ。
### 色を選ぶ [miku:bpmn:userTask:P90009-label-task-02]

[miku:human:input]

[miku:display]

```text
荷札の色を赤・青・緑から選んでください。
```

```miku
outputs: {color: string}
enums:
  color: {red: 赤, blue: 青, green: 緑}
```
### 印字案を作る [miku:bpmn:task:P90009-label-task-03]

[miku:ai:compute]

```miku
outputs: {draft: string}
summary: "印字案は {{draft}} です。"
```
番号と色を半角スラッシュ / で連結する。
### 印字案を確定する [miku:bpmn:userTask:P90009-label-task-04]

[miku:human:approval]

[miku:display]

```text
印字案は {{draft}} です。
この内容で確定してよいですか？
```

```miku
approval: required
subject: draft
```
この内容で確定してよいですか？ 訂正時は新しい案を再提示し、確定を受け取る。
### 荷札を発行する [miku:bpmn:task:P90009-label-task-05]

[miku:ai:compute]

確定済みの印字案を発行済みとして扱う。

```miku
outputs: {label: string}
same_as: {label: P90009-label-task-03.draft}
```
## 荷札を貼る [miku:bpmn:userTask:P90009-00000-task-02]

[miku:human:action]

## 封をする [miku:bpmn:userTask:P90009-00000-task-03]

[miku:human:action]

## 受取箱へ置く [miku:bpmn:userTask:P90009-00000-task-04]

[miku:human:action]

## 完了範囲を確認する [miku:bpmn:task:P90009-00000-task-05]

[miku:ai:compute]

## 受取箱を記録する [miku:bpmn:task:P90009-00000-task-06]

[miku:ai:compute]

```miku
outputs: {label: string}
summary: "{{label}} の処理が完了しました。"
```
同じ荷札について貼付・封・配置の報告を照合し、確定した印字案に /封/受取箱 を付けて返す。
