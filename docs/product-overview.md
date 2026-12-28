# Product overview and glossary

## Vision

Remio (Remember + Memory) helps a family preserve scattered memories and records, understand what they contain, retrieve them in everyday language, and share only what people intend to share.

## Problem

Family content is fragmented across phones, cloud drives, chat apps, paper notices, and old media. File names and folders do not match how people remember: by a person, occasion, approximate time, phrase, or place. Existing sharing models can also blur who owns an item and who may see it.

## Product principles

1. **Memory-shaped retrieval:** accept incomplete natural-language recollections.
2. **Ownership before sharing:** every Asset belongs to exactly one owning Family; record its uploader separately and grant access explicitly.
3. **Consent at every boundary:** Family membership, Family connections, and Asset sharing are affirmative actions.
4. **AI with provenance:** label derived output, retain its source, and support correction.
5. **Photo storage keeps files compact:** resize photos to at most 1,024 pixels on the long edge and save the resized pixels as lossless AVIF by default when it is smaller than the input. Users choose whether to save the original file, which Remio retains byte for byte when saved.
6. **Inclusive families:** do not encode one household structure as the only family structure.

## Glossary

| Term        | Meaning                                                                                             | Status                                       |
| ----------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Remio       | Product name derived from Remember + Memory                                                         | Confirmed                                    |
| User        | An authenticated person                                                                             | Confirmed                                    |
| Family      | Private membership, Asset ownership, and authorization boundary; a User may join multiple Families  | Confirmed concept                            |
| Boss        | Family administrator; every Family has one or more Bosses                                           | Working label; usability/legal review needed |
| Member      | Family participant who cannot delete Assets                                                         | Working label                                |
| Connection  | Approved relationship between two Families                                                          | Confirmed concept                            |
| Asset       | Photo, video, audio, or document owned by exactly one Family, with its uploader recorded separately | Confirmed                                    |
| Original    | Immutable input file retained when the User chooses to save it                                      | Confirmed principle                          |
| Derivative  | Traceable normalized, thumbnail, preview, compressed, OCR, transcript, or embedding output          | Confirmed                                    |
| Share grant | Revocable, per-Asset viewing permission from its owning Family to a connected Family                | Confirmed concept                            |
| Event       | Occasion with a period; an Asset may belong to at most one Event                                    | Confirmed concept                            |
| Memory      | Future editorial/storytelling presentation over Assets and Events                                   | TBD/future                                   |

## Primary users

- A parent collecting household photos and school documents
- A partner jointly organizing memories under the selected Family's ownership
- A grandparent receiving selected memories without seeing the entire library
- A family archivist digitizing older media and finding it later

Remio is not an emergency backup guarantee, public social network, legal document vault, or medical record system in MVP.
