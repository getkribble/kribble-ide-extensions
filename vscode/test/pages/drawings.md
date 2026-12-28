# Drawings and tables

The file `config.yml` has `prefix`, and `módosítás` is in Hungarian: `a`.

| Setting | What it **does** | Usual |
|---|:-:|--:|
| `prefix` | Text before each message | `[Server]` |
| **language** | Of the messages, see [rewards](rewards.md) | `en` |
| `x` | | 12 |

```chart
bar
title: Players each day
unit: k
series: Survival, Skyblock
Mon: 12, 18
Tue: 15, 21
Wed: 14, 25
Thu: 19, 27
```

```diagram
Player [person] -> Proxy: joins
Proxy -> Lobby: sends
Proxy -> Survival: sends
Lobby -> Redis [cylinder]: reads the queue
Survival -> Redis [cylinder]: writes the queue
Survival -> Postgres [cylinder]: saves players
Lobby -> Postgres [cylinder]: loads players
Postgres -> Backup [cloud]: every night
Backup -> Admin [person]: tells
```
