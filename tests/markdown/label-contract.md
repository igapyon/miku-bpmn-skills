<!-- miku-bpmn: markdown-v2 -->
# 荷札を作成して受取箱へ置く [process P90009-00000]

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

## 色付き荷札を発行する [subprocess P90009-00000-task-01]

### 荷札番号を準備する [task P90009-label-task-01]
```miku
outputs: {number: string}
summary: "荷札番号 {{number}} を作成しました。"
```
個数を2倍して1を加え、注文番号とハイフンでつなぐ。
### 色を選ぶ [user P90009-label-task-02]
```miku
outputs: {color: string}
```
荷札の色を選んでください。
### 印字案を作る [task P90009-label-task-03]
```miku
outputs: {draft: string}
summary: "印字案は {{draft}} です。"
```
番号と色を半角スラッシュ / で連結する。
### 印字案を確定する [user P90009-label-task-04]
```miku
approval: required
subject: draft
```
この内容で確定してよいですか？ 訂正時は新しい案を再提示し、確定を受け取る。
### 荷札を発行する [task P90009-label-task-05]
確定済みの印字案を発行済みとして扱う。
## 荷札を貼る [user P90009-00000-task-02]
## 封をする [user P90009-00000-task-03]
## 受取箱へ置く [user P90009-00000-task-04]
## 完了範囲を確認する [task P90009-00000-task-05]
## 受取箱を記録する [task P90009-00000-task-06]
```miku
outputs: {label: string}
summary: "{{label}} の処理が完了しました。"
```
同じ荷札について貼付・封・配置の報告を照合し、確定した印字案に /封/受取箱 を付けて返す。
