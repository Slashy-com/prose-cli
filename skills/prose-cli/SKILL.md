---
name: prose-cli
description: Draft emails, posts, memos, or articles from notes, or polish and rewrite an existing draft using the Prose CLI. Use for requests like “make this sound like me,” “make this less stiff,” or “lightly edit this but keep the facts.”
---

# Write with Prose


Use Prose for the final draft. Gather and verify facts first. If you have a brief or raw notes, pass those directly. If the user supplied a draft to revise, pass it with the requested edit level and the details that must stay intact.

Include the audience, purpose, and relevant context when known. Put required facts, figures, names, quotes, links, and formatting in the prompt. For voice matching, pass up to five authorized writing samples, preferably in the same format as the requested output. Proceed with the available context when there are no samples.

```bash
prose write --prompt 'Make this warmer. Keep Tuesday and $450.' --input draft.txt --reference sample.txt
```

Use `--input -` to read from stdin. Pass each sample through a separate `--reference` flag. The draft goes to stdout.

Use the existing CLI session or the configured `SLASHY_API_KEY` for automation. If neither is available, give the user `prose login` as the browser sign-in step. Keep secrets out of prompts and command arguments.

Check the result against the prompt for factual changes and apply targeted corrections if needed. If an output is a draft for email or social media, return it for review unless the user separately authorized sending or publishing.

If a public reference URL fails, pass an authorized local text sample instead. For insufficient credit or a rate limit, report the CLI error to the user. Wait for the retry interval if the service provides one.
