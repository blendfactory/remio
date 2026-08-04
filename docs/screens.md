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

1. Choose files and target context.
2. Confirm owner and initial share destination.
3. Upload with progress and resumability.
4. Show quarantine/processing states without implying success too early.
5. Make accepted Asset visible; progressively add preview, OCR/transcript, and semantic search.

### Search and inspect

1. Enter a phrase such as “去年の夏、海で撮った子どもの動画”.
2. Apply Family, date, type, person, and Event filters where available.
3. Show why a result matched without exposing inaccessible data.
4. Open Asset detail with owner, source, sharing, AI provenance, and Event context.

### Connect Families and share

1. A Boss sends a Connection request to a specifically selected Family.
2. A receiving Boss reviews requester identity and approves or rejects.
3. Connected state still exposes no Assets.
4. An owner explicitly grants one or more Assets; the recipient sees only those grants.
5. Either Family can disconnect; owners can revoke grants independently.

## States every screen must design

Loading, empty, partial processing, offline/retry, unauthorized, revoked, deleted/retained, and recoverable error. Destructive and privacy-sensitive actions require clear target confirmation.
