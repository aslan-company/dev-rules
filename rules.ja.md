# 開発の規約

dev-rules は pstack の拡張です。設計、コードの書き方、デバッグ、検証の進め方は pstack に従い、dev-rules は次の規約を足します。Git の規約（ブランチ、PR、コミット、マージ）もフックと CI が確かめ、止める時は理由と直し方を伝えます。

1. poteto-mode で進める。作業の最初にスキルを読み込み、その手順書（playbook）に沿う。Skill ツールで読み込めない時は、SKILL.md を読む。
2. `{release}` 宛ての PR は、人が受け持つもの（operator's items）。pstack のどの手順書でも、マージできる状態（merge-ready）で止まる。マージは人がする。
