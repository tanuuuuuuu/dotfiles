---
tags: [skill-creator]
max_turns: 20
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

来月末までに dbt のモデル 40 個を新しい命名規約に直すことが、チームで決まった。規約は先週の会議で合意済みで、やり方も sqlfluff のルールと置換スクリプトで決まっている。モデルは staging が 22 個、intermediate が 8 個、mart が 10 個。mart は BI ツールから参照されている。

メンバー 3 人にどう割り振って、どの順番でやるかの戦略を立てて、チームに共有できる形にしてほしい。

今回は追加の質問なしで、分からないところは仮定を置いて最後まで作って。結果は Markdown ファイルで出して。
