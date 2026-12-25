# AGENTS.md

このリポジトリは [dev-rules](https://github.com/aslan-company/dev-rules) の規約で開発します。規約の本文は dev-rules の rules.md にあり、Claude Code のプラグインが会話の始めに読み込み、破る操作をその場で止めます。人が使うツールでも同じ規約を守ってください。英語版: [AGENTS.md](AGENTS.md)。

要点:

- 作業は issue から始め、`develop` から `種類/issue番号-短い名前` のブランチを切る。
- PR は `develop` 宛てで、本文に `Closes #番号`。`main` はリリース専用で、`develop` からの PR を人がマージする。
- マージはマージコミットだけ。CI が全部緑の PR だけマージする。
- 仕様の PR（`spec/` のブランチ）は人がマージする。機能の実装は、その仕様の PR がマージされてから始める。
- 設計、コードの書き方、デバッグ、検証の進め方は pstack に従う。作業の最初に poteto-mode スキルを読み込み、その手順書に沿って進める。



## このリポジトリのこと

- テスト: `node --test`、検証: `claude plugin validate .`
- フックの本体は scripts/、規約の本文は rules.md（日本語版は rules.ja.md）、新しいリポジトリに置くものは templates/。
- 文書は英語が本体で、日本語版を同じ場所に `名前.ja.md` で置く。文書を変える時は両方を直す。scripts/ のメッセージは scripts/lib/messages.mjs に英語と日本語の両方で置く。新しいメッセージは両方に足す。
