# Hardware and Attestation Docs

This is a plain static documentation site for Android hardware backed security, TEE, StrongBox, Android key attestation, Meta Quest Attestation API, Meta User Verification, nonce handling, server validation, and practical security policy.

## Files

index.html is the built page. assets contains the fingerprinted styles, scripts, fonts, and images. vercel.json contains the small Vercel configuration. These are the only files Vercel serves.

source contains what the page is built from. It is excluded from deployment by .vercelignore.

* source/content.html contains the documentation text.
* source/styles.css contains the design.
* source/app.js contains navigation, search, preferences, sequence stepping, and copying.
* source/scene/scene.js contains the 3D scene. One canvas is shared by the opening, the chapter headers and the footer. It loads after the page and falls back to still images without WebGL or with reduced motion.
* source/scene/life.js contains the birds, key fish, cables, bubbles and splashes in that scene.
* source/scene/place.js contains the shore, masts, mist, lanterns, sunken boards and lettering.
* source/scene/lens.js contains the bloom, focus, colour grade and grain, with lower steps for slower machines.
* source/sound.js generates the optional sound. It is off by default and only downloaded when switched on.
* source/build.py assembles index.html and fingerprints every asset.
* source/check.py confirms the built text matches content.html character for character and that no link is broken. The working figures added in build.py are left out of that comparison.

## Deploy with Vercel CLI

```text
npm i -g vercel
cd attestation-docs
vercel --prod
```

## Deploy with GitHub

Create a repository, upload these files, import the repository in Vercel, select Other for the framework preset, leave the build command empty, and deploy.

## Edit content

Open source/content.html and search for the section heading you want to change. Each topic is inside a section with an id. Add another section using the same structure and add a matching link in the sidebar navigation in that file. Then rebuild. Building needs Node and Python 3.

```text
cd source
npm install
npm run build
```

## Deployment integrity

Deploy index.html and assets together. The build renames any asset whose contents change, so browsers never reuse an old file.
