# Screen map

## MVP navigation

```text
Public
├── Landing
├── Sign in / sign up
└── Legal and trust

Authenticated
├── Home
│   ├── Recent Assets
│   ├── Events
│   └── Processing status
├── Search
│   └── Result detail / source context
├── Library
│   ├── Upload
│   ├── Asset detail
│   └── Share settings
├── Events
│   ├── Event detail
│   └── Create / edit Event
├── Families
│   ├── Family switcher
│   ├── Members and invitations
│   └── Connections and requests
└── Settings
    ├── Profile and sessions
    ├── Storage / export / deletion
    └── Privacy and notifications
```

## Critical flows

### Upload and understand

1. Choose files and the owning Family.
2. Confirm the owning Family; Remio records the signed-in User as uploader separately.
3. Offer a preview and size comparison for the lossless AVIF. Explain the 1,024-pixel long-edge limit. Show the reason for each photo that cannot be converted and continue saving the photos that can.
4. Convert and upload the selected photos in one batch. Show per-photo processing and upload states and let users retry failed uploads.
5. Show quarantine and processing states until the upload is accepted.
6. Make the accepted Asset visible and progressively add preview, OCR or transcript, and semantic search.

### Browse photos

Use the [Remio brand mark](brand.md) above the photo grid and the brand palette for the library controls and surfaces.

1. Pinch the photo grid to change its density while keeping the photo under the gesture in view.
2. Tap a photo to open its detail. Swipe horizontally to move between adjacent photos.
3. Pinch or double-tap to zoom, and drag to inspect the zoomed photo.
4. Swipe down from the unzoomed photo to return to its position in the grid. Provide buttons for the same navigation and zoom controls.
5. Load more photos as the user approaches the end of the grid.

### Search and inspect

1. Enter a phrase such as “去年の夏、海で撮った子どもの動画”.
2. Apply Family, date, type, person, and Event filters where available.
3. Show why a result matched without exposing inaccessible data.
4. Open Asset detail with owning Family, uploader, source, sharing, AI provenance, and optional Event context.

### Connect Families and share

1. A Boss sends a Connection request to a specifically selected Family.
2. A receiving Boss reviews requester identity and approves or rejects.
3. Connected state still exposes no Assets.
4. A member of the owning Family selects individual Assets, or filters/searches and confirms a fixed bulk selection.
5. Remio records a view-only grant for each Asset; the recipient Family cannot modify or reshare it.
6. Either Family can disconnect; the owning Family can revoke grants independently.

### Update and delete an Asset

1. A member of the owning Family can update Asset metadata and sharing.
2. Only a Boss of the owning Family is shown and permitted the delete action.
3. A Member or a recipient Family is denied deletion by server-side authorization.

## States every screen must design

Loading, empty, partial processing, offline/retry, unauthorized, revoked, deleted/retained, and recoverable error. Destructive and privacy-sensitive actions require clear target confirmation.
