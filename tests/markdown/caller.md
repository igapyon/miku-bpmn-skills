<!-- miku-bpmn: markdown-v2 -->
# 2つの注文の荷札を処理する [miku:bpmn:process:P90011-00000]

順に処理して、各注文の結果を返す。

## 最初の荷札 [miku:bpmn:callActivity:first]

```miku
call: P90009-00000
bindings:
  order: K7
  count: 3
outputs:
  label: string
returns:
  label: label
```

## 次の荷札 [miku:bpmn:callActivity:second]

```miku
call: P90009-00000
bindings:
  order: M2
  count: 2
outputs:
  label: string
returns:
  label: label
```
