# Shader programs in the look trial

Counted after a real loading-screen warm-up, in single player, upright. "Drawn" was counted by day and by night, flashlight on and off, while walking and after turning round. Nothing compiled after loading.

All lit programs share the same light set on each preset, so lights make no variants. In the last column: `inst` instanced, `vCol` vertex colours, `aTest` cut-out, `a2c` cut-out softened by multisampling, `skin` skeleton, `flip` / `2side` which faces are drawn, `nrm` / `rough` / `emis` texture maps.

In co-op the stand-ins for other players' bodies are still built, so the count is higher there.

## Medium: 85 before, 49 now (limit 60)

| #   | Owner          | Program                    | Drawn in the trial         | Why it is a variant of its own                                                                            |
| --- | -------------- | -------------------------- | -------------------------- | --------------------------------------------------------------------------------------------------------- |
| 1   | camp stash     | wooden_crate_01            | yes, once the camera turns | map+nrm+metal+rough · nrmT · 2side                                                                        |
| 2   | combat effects | blood-decals               | yes                        | map+nrm · inst instColor nrmT                                                                             |
| 3   | combat effects | blood-mist                 | yes                        | map · inst instColor                                                                                      |
| 4   | fire           | ash bed                    | yes, once the camera turns | its own shader                                                                                            |
| 5   | fire           | campfire-coals             | yes, once the camera turns | vCol                                                                                                      |
| 6   | fire           | campfire-log               | yes                        | map+nrm+rough · nrmT vCol                                                                                 |
| 7   | fire           | embers                     | yes                        | its own shader                                                                                            |
| 8   | fire           | flames or smoke            | yes                        | its own shader                                                                                            |
| 9   | fire           | flames or smoke            | yes                        | its own shader                                                                                            |
| 10  | flashlight     | beam cone                  | co-op only; still built    | 2side                                                                                                     |
| 11  | flashlight     | fake light pool            | co-op only; still built    | its own shader                                                                                            |
| 12  | flashlight     | flashlight-barrel          | yes                        | vCol                                                                                                      |
| 13  | flashlight     | flashlight-glow            | yes                        | its own shader                                                                                            |
| 14  | flashlight     | flashlight-lens            | yes                        | map+emis                                                                                                  |
| 15  | post stack     | DownsamplingMaterial       | yes                        | its own shader                                                                                            |
| 16  | post stack     | EffectMaterial             | yes                        | its own shader                                                                                            |
| 17  | post stack     | EffectMaterial             | yes                        | its own shader                                                                                            |
| 18  | post stack     | LuminanceMaterial          | yes                        | its own shader                                                                                            |
| 19  | post stack     | UpsamplingMaterial         | yes                        | its own shader                                                                                            |
| 20  | shadow maps    | –                          | yes                        | aTest · 2side                                                                                             |
| 21  | shadow maps    | –                          | yes                        | aTest · flip                                                                                              |
| 22  | shadow maps    | –                          | yes                        | flip                                                                                                      |
| 23  | shadow maps    | –                          | yes                        | inst instColor aTest · 2side                                                                              |
| 24  | shadow maps    | –                          | yes                        | inst instColor aTest · flip                                                                               |
| 25  | shadow maps    | –                          | yes                        | inst instColor · flip                                                                                     |
| 26  | shadow maps    | –                          | yes                        | map · flip                                                                                                |
| 27  | shadow maps    | –                          | yes                        | map · inst instColor aTest · 2side                                                                        |
| 28  | shadow maps    | –                          | yes                        | map · inst instColor aTest · 2side · dappled shade                                                        |
| 29  | shadow maps    | –                          | yes                        | skin flip                                                                                                 |
| 30  | shared         | contact-shadow             | yes                        | map · inst instColor · premul                                                                             |
| 31  | trial          | –                          | yes                        | flip                                                                                                      |
| 32  | trial          | –                          | yes                        | inst instColor                                                                                            |
| 33  | trial          | –                          | yes                        | inst instColor vCol · 2side a2c · constants –,–,–,true,"uv",0.8,0.45,0.6,–,–,–,–,true,–,true,"marked",–,– |
| 34  | trial          | –                          | yes                        | inst instColor vCol · a2c · constants –,–,–,true,"uv",0.62,0.75,1.5,true,0.32,–,–,–,true,–,–,–,–          |
| 35  | trial          | –                          | yes                        | inst instColor vCol · a2c · constants –,–,–,true,"uv",0.62,1,0.8,true,0.3,–,–,–,true,–,–,–,–              |
| 36  | trial          | –                          | yes                        | inst instColor vCol · a2c · constants –,–,–,–,–,–,–,–,–,–,–,–,–,–,–,–,true,–                              |
| 37  | trial          | –                          | yes                        | inst instColor vCol · constants –,–,–,true,"bind",0.55,0.85,1.1,true,0.8,–,–,–,–,–,–,–,–                  |
| 38  | trial          | –                          | yes                        | inst instColor vCol · constants –,–,–,true,"bind",0.55,0.85,1.1,–,–,–,–,–,–,–,–,–,–                       |
| 39  | trial          | –                          | yes                        | its own shader                                                                                            |
| 40  | trial          | –                          | yes                        | its own shader                                                                                            |
| 41  | trial          | –                          | yes                        | map · inst instColor aTest vCol · 2side a2c · constants –,true,0.7,–,–,–,–,–,–,–,–,true,–,–,–,–,–,–       |
| 42  | trial          | –                          | yes                        | vCol · 2side a2c · constants –,–,0.35,–,–,–,–,–,–,–,–,–,true,–,true,true,–,–                              |
| 43  | trial          | –                          | yes                        | vCol · 2side a2c · constants –,–,–,true,"uv",0.8,0.45,0.6,–,–,–,–,true,–,true,"marked",–,–                |
| 44  | trial          | –                          | yes                        | vCol · a2c · constants –,–,–,true,"uv",0.8,0.45,0.7,–,–,–,–,–,–,true,–,–,–                                |
| 45  | trial          | –                          | yes                        | vCol · constants true,–,–,–,–,–,–,–,–,–,0.8,–,–,–,–,–,–,–                                                 |
| 46  | trial          | –                          | yes                        | vCol · constants –,–,–,true,"uv",0.7,0.9,1.2,–,–,–,–,–,–,–,–,–,–                                          |
| 47  | trial          | –                          | yes                        | vCol · constants –,–,–,true,–,–,–,–,–,–,–,–,–,–,–,–,–,"ground"                                            |
| 48  | trial          | –                          | yes                        | vCol · constants –,–,–,–,–,–,–,–,–,–,–,–,–,–,–,–,–,–                                                      |
| 49  | trial          | trial-player               | yes                        | vCol · skin · constants true,–,–,true,"bind",9,0.35,0.35,–,–,1,–,–,–,–,–,–,"cloth"                        |
| 50  | combat effects | wound cap                  | **no: removed**            | nrm · nrmT                                                                                                |
| 51  | flashlight     | flashlight-barrel          | **no: removed**            | vCol · see-through                                                                                        |
| 52  | flashlight     | flashlight-lens            | **no: removed**            | map+emis                                                                                                  |
| 53  | old body       | Eye                        | **no: removed**            | map                                                                                                       |
| 54  | old body       | Eye                        | **no: removed**            | map · skin                                                                                                |
| 55  | old body       | Eye                        | **no: removed**            | map · skin · see-through                                                                                  |
| 56  | old body       | Eyebrows                   | **no: removed**            | its own shader                                                                                            |
| 57  | old body       | Eyebrows                   | **no: removed**            | skin                                                                                                      |
| 58  | old body       | Eyebrows                   | **no: removed**            | skin · see-through                                                                                        |
| 59  | old body       | FacialHair                 | **no: removed**            | aTest · flip a2c · see-through                                                                            |
| 60  | old body       | FacialHairShell            | **no: removed**            | aTest · 2side a2c                                                                                         |
| 61  | old body       | FacialHairShell            | **no: removed**            | aTest · a2c · see-through                                                                                 |
| 62  | old body       | FacialHairShell            | **no: removed**            | aTest · flip a2c · see-through                                                                            |
| 63  | old body       | Hair                       | **no: removed**            | aTest vCol · 2side a2c                                                                                    |
| 64  | old body       | Hair                       | **no: removed**            | aTest vCol · a2c                                                                                          |
| 65  | old body       | Hair                       | **no: removed**            | aTest vCol · a2c · see-through                                                                            |
| 66  | old body       | Hair                       | **no: removed**            | aTest vCol · flip a2c · see-through                                                                       |
| 67  | old body       | Hair                       | **no: removed**            | aTest · 2side a2c                                                                                         |
| 68  | old body       | Hair                       | **no: removed**            | aTest · a2c                                                                                               |
| 69  | old body       | Hair                       | **no: removed**            | aTest · a2c · see-through                                                                                 |
| 70  | old body       | Skin                       | **no: removed**            | its own shader                                                                                            |
| 71  | old body       | Skin                       | **no: removed**            | skin                                                                                                      |
| 72  | old body       | Skin                       | **no: removed**            | skin · see-through                                                                                        |
| 73  | old body       | Skin                       | **no: removed**            | vCol                                                                                                      |
| 74  | old body       | Skin                       | **no: removed**            | vCol · skin                                                                                               |
| 75  | old body       | Skin                       | **no: removed**            | vCol · skin · see-through                                                                                 |
| 76  | old body       | Stubble                    | **no: removed**            | flip                                                                                                      |
| 77  | old body       | Stubble                    | **no: removed**            | flip · see-through                                                                                        |
| 78  | old body       | Stubble                    | **no: removed**            | its own shader                                                                                            |
| 79  | old body       | Stubble                    | **no: removed**            | see-through                                                                                               |
| 80  | old body       | Top                        | **no: removed**            | its own shader                                                                                            |
| 81  | old body       | Top                        | **no: removed**            | skin                                                                                                      |
| 82  | old body       | Top                        | **no: removed**            | skin · see-through                                                                                        |
| 83  | old body       | depth twin of a faded body | **no: removed**            | skin                                                                                                      |
| 84  | old fire ring  | campfire-stone             | **no: removed**            | map+nrm+rough · nrmT                                                                                      |
| 85  | old sky        | night-sky                  | **no: removed**            | flip                                                                                                      |

## Low: 73 before, 37 now (limit 40)

| #   | Owner          | Program                    | Drawn in the trial         | Why it is a variant of its own                                                                        |
| --- | -------------- | -------------------------- | -------------------------- | ----------------------------------------------------------------------------------------------------- |
| 1   | camp stash     | wooden_crate_01            | yes, once the camera turns | map+nrm+metal+rough · nrmT · 2side                                                                    |
| 2   | combat effects | blood-decals               | yes                        | map+nrm · inst instColor nrmT                                                                         |
| 3   | combat effects | blood-mist                 | yes                        | map · inst instColor                                                                                  |
| 4   | fire           | ash bed                    | yes, once the camera turns | its own shader                                                                                        |
| 5   | fire           | campfire-coals             | yes, once the camera turns | vCol                                                                                                  |
| 6   | fire           | campfire-log               | yes                        | map+nrm+rough · nrmT vCol                                                                             |
| 7   | fire           | embers                     | yes                        | its own shader                                                                                        |
| 8   | fire           | flames or smoke            | yes                        | its own shader                                                                                        |
| 9   | fire           | flames or smoke            | yes                        | its own shader                                                                                        |
| 10  | flashlight     | beam cone                  | yes                        | 2side                                                                                                 |
| 11  | flashlight     | fake light pool            | co-op only; still built    | its own shader                                                                                        |
| 12  | flashlight     | flashlight-barrel          | yes                        | vCol                                                                                                  |
| 13  | flashlight     | flashlight-glow            | yes                        | its own shader                                                                                        |
| 14  | flashlight     | flashlight-lens            | yes                        | map+emis                                                                                              |
| 15  | post stack     | EdgeDetectionMaterial      | yes                        | its own shader                                                                                        |
| 16  | post stack     | EffectMaterial             | yes                        | its own shader                                                                                        |
| 17  | post stack     | EffectMaterial             | yes                        | its own shader                                                                                        |
| 18  | post stack     | SMAAWeightsMaterial        | yes                        | its own shader                                                                                        |
| 19  | shared         | contact-shadow             | yes                        | map · inst instColor · premul                                                                         |
| 20  | trial          | –                          | yes                        | flip                                                                                                  |
| 21  | trial          | –                          | yes                        | inst instColor                                                                                        |
| 22  | trial          | –                          | yes                        | inst instColor vCol · 2side · constants –,–,–,true,"uv",0.8,0.45,0.6,–,–,–,–,true,–,true,"marked",–,– |
| 23  | trial          | –                          | yes                        | inst instColor vCol · constants –,–,–,true,"bind",0.55,0.85,1.1,true,0.8,–,–,–,–,–,–,–,–              |
| 24  | trial          | –                          | yes                        | inst instColor vCol · constants –,–,–,true,"bind",0.55,0.85,1.1,–,–,–,–,–,–,–,–,–,–                   |
| 25  | trial          | –                          | yes                        | inst instColor vCol · constants –,–,–,true,"uv",0.62,0.75,1.5,true,0.32,–,–,–,true,–,–,–,–            |
| 26  | trial          | –                          | yes                        | inst instColor vCol · constants –,–,–,true,"uv",0.62,1,0.8,true,0.3,–,–,–,true,–,–,–,–                |
| 27  | trial          | –                          | yes                        | inst instColor vCol · constants –,–,–,–,–,–,–,–,–,–,–,–,–,–,–,–,true,–                                |
| 28  | trial          | –                          | yes                        | its own shader                                                                                        |
| 29  | trial          | –                          | yes                        | map · inst instColor aTest vCol · 2side a2c · constants –,true,0.7,–,–,–,–,–,–,–,–,true,–,–,–,–,–,–   |
| 30  | trial          | –                          | yes                        | vCol · 2side · constants –,–,0.35,–,–,–,–,–,–,–,–,–,true,–,true,true,–,–                              |
| 31  | trial          | –                          | yes                        | vCol · 2side · constants –,–,–,true,"uv",0.8,0.45,0.6,–,–,–,–,true,–,true,"marked",–,–                |
| 32  | trial          | –                          | yes                        | vCol · constants true,–,–,–,–,–,–,–,–,–,0.8,–,–,–,–,–,–,–                                             |
| 33  | trial          | –                          | yes                        | vCol · constants –,–,–,true,"uv",0.7,0.9,1.2,–,–,–,–,–,–,–,–,–,–                                      |
| 34  | trial          | –                          | yes                        | vCol · constants –,–,–,true,"uv",0.8,0.45,0.7,–,–,–,–,–,–,true,–,–,–                                  |
| 35  | trial          | –                          | yes                        | vCol · constants –,–,–,true,–,–,–,–,–,–,–,–,–,–,–,–,–,"ground"                                        |
| 36  | trial          | –                          | yes                        | vCol · constants –,–,–,–,–,–,–,–,–,–,–,–,–,–,–,–,–,–                                                  |
| 37  | trial          | trial-player               | yes                        | vCol · skin · constants true,–,–,true,"bind",9,0.35,0.35,–,–,1,–,–,–,–,–,–,"cloth"                    |
| 38  | combat effects | wound cap                  | **no: removed**            | nrm · nrmT                                                                                            |
| 39  | flashlight     | flashlight-barrel          | **no: removed**            | vCol · see-through                                                                                    |
| 40  | flashlight     | flashlight-lens            | **no: removed**            | map+emis                                                                                              |
| 41  | old body       | Eye                        | **no: removed**            | map                                                                                                   |
| 42  | old body       | Eye                        | **no: removed**            | map · skin                                                                                            |
| 43  | old body       | Eye                        | **no: removed**            | map · skin · see-through                                                                              |
| 44  | old body       | Eyebrows                   | **no: removed**            | its own shader                                                                                        |
| 45  | old body       | Eyebrows                   | **no: removed**            | skin                                                                                                  |
| 46  | old body       | Eyebrows                   | **no: removed**            | skin · see-through                                                                                    |
| 47  | old body       | FacialHair                 | **no: removed**            | aTest · flip a2c · see-through                                                                        |
| 48  | old body       | FacialHairShell            | **no: removed**            | aTest · 2side a2c                                                                                     |
| 49  | old body       | FacialHairShell            | **no: removed**            | aTest · a2c · see-through                                                                             |
| 50  | old body       | FacialHairShell            | **no: removed**            | aTest · flip a2c · see-through                                                                        |
| 51  | old body       | Hair                       | **no: removed**            | aTest vCol · 2side a2c                                                                                |
| 52  | old body       | Hair                       | **no: removed**            | aTest vCol · a2c                                                                                      |
| 53  | old body       | Hair                       | **no: removed**            | aTest vCol · a2c · see-through                                                                        |
| 54  | old body       | Hair                       | **no: removed**            | aTest vCol · flip a2c · see-through                                                                   |
| 55  | old body       | Hair                       | **no: removed**            | aTest · 2side a2c                                                                                     |
| 56  | old body       | Hair                       | **no: removed**            | aTest · a2c                                                                                           |
| 57  | old body       | Hair                       | **no: removed**            | aTest · a2c · see-through                                                                             |
| 58  | old body       | Skin                       | **no: removed**            | its own shader                                                                                        |
| 59  | old body       | Skin                       | **no: removed**            | skin                                                                                                  |
| 60  | old body       | Skin                       | **no: removed**            | skin · see-through                                                                                    |
| 61  | old body       | Skin                       | **no: removed**            | vCol                                                                                                  |
| 62  | old body       | Skin                       | **no: removed**            | vCol · skin                                                                                           |
| 63  | old body       | Skin                       | **no: removed**            | vCol · skin · see-through                                                                             |
| 64  | old body       | Stubble                    | **no: removed**            | flip                                                                                                  |
| 65  | old body       | Stubble                    | **no: removed**            | flip · see-through                                                                                    |
| 66  | old body       | Stubble                    | **no: removed**            | its own shader                                                                                        |
| 67  | old body       | Stubble                    | **no: removed**            | see-through                                                                                           |
| 68  | old body       | Top                        | **no: removed**            | its own shader                                                                                        |
| 69  | old body       | Top                        | **no: removed**            | skin                                                                                                  |
| 70  | old body       | Top                        | **no: removed**            | skin · see-through                                                                                    |
| 71  | old body       | depth twin of a faded body | **no: removed**            | skin                                                                                                  |
| 72  | old fire ring  | campfire-stone             | **no: removed**            | map+nrm+rough · nrmT                                                                                  |
| 73  | old sky        | night-sky                  | **no: removed**            | flip                                                                                                  |
