#!/bin/sh
# develop と main への直接 push を止める。lefthook は変更ファイルのない push で run のジョブを飛ばすので、script で動かす。
while read -r local_ref local_sha remote_ref remote_sha; do
  case "$remote_ref" in
    refs/heads/develop | refs/heads/main)
      echo "develop と main へは直接 push せず、作業ブランチから PR にしてください。"
      exit 1
      ;;
  esac
done
