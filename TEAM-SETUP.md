# FieldScout | Team development

This archive contains the editable FieldScout website and its standalone build. Extract all files together. Open the root `index.html` in Chrome or Edge for an offline preview. No server or package installation is needed to view it.

## Share on GitHub

Send this ZIP directly to teammates. For a GitHub repository, extract it first. Copy the contents of the extracted folder into the root of your repository, including `.gitignore`. Keep `src/` and `video_1220/` intact. GitHub Desktop is convenient for committing these files. Check that the root contains `index.html` next to `package.json`.

If you publish from the root of the main branch on GitHub Pages, keep the generated root `index.html` in version control. A Pages deployment from a branch will serve the built HTML. Editing the source alone will not regenerate that file.

The Q7 recording is embedded in the standalone website and included separately as build input. Only publish if you have permission to share it. Keep private recordings, match exports, notes and secrets out of the repository.

## Edit and rebuild

Use Node.js 22.12 or later and pnpm. In the extracted directory, run the following commands in order.

```sh
pnpm install --frozen-lockfile --node-linker=hoisted --ignore-scripts
node build.mjs
node --test replay.test.js portable.test.js
```

The install skips dependency setup scripts. Leave optional dependencies enabled so the platform binaries are installed. The hoisted install lets the build read license files from the top-level dependencies. The build generates both the root `index.html` and a separate `dist/` folder. For Netlify manual deployment, upload the generated `dist/` folder.

- Edit the interface in `src/main.jsx`, the other React components, and the stylesheets in `src/`.
- Edit video recognition and tracking in `src/vision/`.
- Keep `sample.json` and `video_1220/Q7.mp4` together. The other recordings are optional.
- Work on a branch, rebuild, run the tests, then open the generated page to check your changes. Include your source edits and the rebuilt root `index.html` in the same pull request when publishing from the repository root.

## Optional Python tools

The local Python service needs the generated `dist/` folder. Build the frontend first, then follow the Python setup in `README.md`. Tests that require the optional M11 video may be skipped. The browser version works independently of Python.
