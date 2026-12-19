# lauritsm.github.io

my music portfolio. live at https://lauritsm.github.io

## adding a project

easiest: go to https://lauritsm.github.io/admin.html, fill in the form, done.
it shows up on the site about a minute later.

the first time, the admin page asks for a github key. make one here:
https://github.com/settings/personal-access-tokens/new
- repository access: only `lauritsm.github.io`
- permissions: **contents → read and write**

the key is saved in that browser only.

## by hand

every project is one entry in `projects.json`:

```json
{
  "title": "song or record name",
  "artist": "tigeroak",
  "date": "2026-11-01",
  "role": "producer, keys",
  "link": "https://open.spotify.com/…",
  "cover": "covers/my-cover.jpg"
}
```

put the cover image in `covers/` (or use a full image url). `artist` is optional. order doesn't matter, the site sorts newest first.

## other things

- background music: upload on the admin page, or put a file in `music/` and point to it in `site.json`
- accent colour: change `--accent` at the top of `style.css`
- after changing style.css or main.js, bump the `?v=` number in index.html so browsers pick it up
- about and contact text: in `index.html`, look for `EDIT ME`
