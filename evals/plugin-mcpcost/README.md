# Eval suite of the mcpcost plugin

Seven cases that tell if a change to a skill breaks it. Run them before you change `plugins/mcpcost/skills/` or the descriptions of the
tools of the MCP server.

```bash
scripts/plugin-eval.sh
```

- The suite is not in the plugin folder. The Claude directory reads each file of `plugins/mcpcost`, and it refused
  the version that had the suite there (a rule about frontmatter keys). The script puts a copy in
  `plugins/mcpcost/evals` for the run and removes it after. A link does not work: the command refuses it.
- The script runs `claude plugin eval plugins/mcpcost` with `--no-publish`, so the report stays on this machine. Set
  `RUNS`, `MODEL` or `MAX_COST_USD` to change the defaults (1, sonnet, 6). More options go after the script name.
- Each case runs two times: with the plugin and without it. The score is that of the run with the plugin.
- The MCP server is a mock (`<case>/mocks/mcpcost/`). The files are answers of the real server from 2026-12-17, cut
  short. `mocks/mcpcost/_tools.json` is the tool list of the server, so the cases read the real descriptions: make it
  again after a change (`toolsList` in `site/src/lib/mcp-snapshot.json`). No case calls the network, so a run does not change the counts of use on the board.
- A grader of the type `tool_used` with `tool: Skill` tells if the right skill started. In a run with two arms it is a
  sign only, not a part of the score.

| Case | What it tests |
|---|---|
| `fix-fastmcp` | `fix-server`: a PyPI package that stops on the FastMCP rename, and the fix `mcp<2` |
| `fix-server-is-up` | `fix-server`: the board says that the server answers, so the fault is local |
| `pick-for-a-job` | `pick-server`: a search for a job, with real names and costs |
| `pick-named-server` | `pick-server`: a named server, its sign-in and the cost of its package |
| `pick-official` | `pick-server`: for a product, the server of its maker is named first |
| `measure-context` | `measure`: the command `npx mcpcost` for a full context |
| `control-no-mcp` | No skill and no tool for a request with no MCP server in it |

Results go to `evals/plugin-mcpcost/results/`, which git does not keep.
