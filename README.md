# Siddu

Vanish from your video call with a finger snap. A browser extension for calls in the browser: Google Meet, Zoom, Teams, Instagram, Messenger (on facebook.com or messenger.com), Snapchat, WhatsApp Web, and Discord.

- **Snap your fingers:** you crumble into particles.
- **Draw circles in the air with your palm** (about two turns): a ring of sparks opens around you, follows you, and shuts with you gone.
- **Hold your ninja pose:** you vanish in a puff of smoke. You teach it your own pose once, which takes about 12 seconds.
- Do any of them again to come back. Each has its own sound, which only you hear.

All the effects, sounds and detection are our own code. Nothing is downloaded, and your camera and mic are processed only on your computer.

**Try it without installing:** https://siddduu07.github.io/snap-vanish/

## Install (Brave or Chrome)

1. On this page, press **Code**, then **Download ZIP**, and unzip it somewhere you will keep it.
2. Open `brave://extensions` (or `chrome://extensions`) and turn on **Developer mode**.
3. Press **Load unpacked** and choose the `extension` folder inside the unzipped folder.

The browser runs the extension from that folder, so don't move or delete it.

## Use

1. Open your call in the browser and turn on your camera. Reload the page if it was already open.
2. Click the Siddu icon, press **Save empty room**, and step out of view until the countdown ends.
3. Come back and press **Teach my ninja pose**. Follow the messages on the call page: sit normally, then hold the pose.
4. Snap, circle your palm, or hold the pose.

| Shortcut (Mac) | Windows / Linux | Does |
| --- | --- | --- |
| Option+Shift+S | Alt+Shift+S | Snap |
| Option+Shift+N | Alt+Shift+N | Ninja smoke |
| Option+Shift+P | Alt+Shift+P | Spark portal |
| Option+Shift+R | Alt+Shift+R | Save the empty room |

## Good to know

- Keep the laptop still. If it moves or the light changes a lot, save the empty room again.
- Siddu listens for finger snaps while your camera is on, even if you are muted in the call. You can turn this off in the popup.
- Claps and loud typing can set it off. Lower the sensitivity in the popup.
- Hand moves need your hands in the picture. If you sit close, raise them or sit back.
- If the ninja pose stops working after you change place or light, teach it again.
- Clothes close to the wall colour may fade instead of crumbling.
- Desktop call apps are not supported.

## Files

- `extension/snap-engine.js`: the effects, sounds and snap detection
- `extension/snap-hands.js`: reads the palm circles and your ninja pose
- `extension/hook.js`: gives the call the edited camera
- `extension/bridge.js`, `background.js`, `popup.*`: settings, shortcuts and buttons
- `index.html`: the practice page
- `privacy.html`: the privacy policy

Siddu is an independent project. It is not made by, connected to or endorsed by any of the call services named here.
