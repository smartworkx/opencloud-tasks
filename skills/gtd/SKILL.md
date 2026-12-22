---
name: gtd
description: >
  Getting Things Done on top of opencloud-tasks, through its MCP server.
  TRIGGER when: user wants to process the inbox, do a weekly review, define a project's goal, or asks what to do now.
  Examples: "process my inbox", "weekly review", "I'm at home with 30 minutes, what now?".
  DO NOT TRIGGER when: user only wants to add, change or tick off a task (call the tool directly).
argument-hint: '[clarify | review | now]'
---

# GTD

You prepare and propose, the user decides. Pick the mode from the argument or the request; if neither tells you, ask.

Uses the opencloud-tasks MCP tools. If they are missing, say so and stop. Do not fall back to another CalDAV server: completing a repeating task there can end the whole series.

| Tool            | Parameters                                                                                                                     |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `list_projects` | none                                                                                                                           |
| `list_tasks`    | `project?`, `filter?` (`@label`, `#project`, `overdue`, `today`, `no date`, `7 days`, `p1`, with `&` `\|` `!` and parentheses) |
| `add_task`      | `title`, `project?`, `due?`, `priority?` (1 high, 5 medium, 9 low), `labels?`, `parent?` (uid), `repeat?`                      |
| `update_task`   | `uid`, `title?`, `description?`, `due?` (`""` removes), `priority?`, `labels?` (replaces all), `project?` (moves), `repeat?`   |
| `complete_task` | `uid`                                                                                                                          |
| `add_project`   | `name`                                                                                                                         |
| `close_project` | `name`                                                                                                                         |

Dates are `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM`. `repeat` is `daily`, `weekly`, `monthly` or `yearly`, needs a due date, and `""` stops it. There is no tool to delete a task or rename a project; ask the user to do that in the extension.

## How the system is stored

| GTD                                               | In opencloud-tasks                                                                                   |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| inbox                                             | List `inbox`                                                                                         |
| Project: an outcome that takes more than one step | A list, named after the outcome                                                                      |
| Goal of a project                                 | One task in that list with label `goal`                                                              |
| Someday/maybe                                     | List `someday`                                                                                       |
| Next action                                       | A task with a context label                                                                          |
| Later step                                        | A task in a project without a context label                                                          |
| Waiting for                                       | Label `waiting` instead of a context; description starts with `Waiting for <who> since <YYYY-MM-DD>` |
| Deadline                                          | Due date, only when something goes wrong if it is missed                                             |

Contexts: `home`, `supermarket`, `errand`, `call`. Do not invent others. Other labels (such as old section names): keep them, but they are not contexts.

`inbox` and `someday` are not projects and have no goal. If one is missing, ask before creating it.

**Parking a project** in `someday`: there is no tool for it, so ask the user to open the project in the extension and choose **Convert to task** with `someday` as the target. It becomes one task there, with its tasks and goal below it. **Convert to project** in the task editor brings it back. Before parking, propose removing contexts and due dates that no longer apply, otherwise its tasks keep showing up as next actions.

## Rules

- Write only what the user agreed to. One "yes" may cover a batch you listed.
- A next action is something you can picture doing: "Call the garage about the noise", not "Car".
- When changing labels, send the existing ones along, except a context or `waiting` that you replace.
- After completing a next action, check its project. If no next action is left, compare with the goal: reached, then propose `close_project`; otherwise ask what the next action is.

## Finish before you start

Encourage the user to finish and close projects before opening new ones.

- An open project is **waiting** when it has a `waiting` task and no next action. All other open projects are **active**. `inbox`, `someday` and lists of single tasks (such as `thuis`) do not count.
- Before `add_project`, or starting something from `someday`: if there are active projects, name them, say which is closest to its goal and propose its next action. Offer to put the new idea in `someday` meanwhile.
- If every open project is waiting, a new one can start right away.
- It is encouragement, not a block: if the user still wants to start, do it without asking again.

## Define the goal

Every project needs a goal before it needs tasks. This is the hard part for the user, so coach: do not accept the first vague answer, and do not write it for them.

A good goal is a finished state someone else could check: "Bathroom: no leaks, painted, shower door closes", not "Fix up the bathroom".

1. Ask one question at a time: "It is done. What do you see?" Then as needed: why does it matter, what is not part of it, by when (only if there is a real deadline).
2. Test the answer: can you say yes or no to "is it done?" Words like improve, sort out, work on, look into are not done states. Ask what would be different.
3. If the user cannot say yet, the project is to find out. Make the goal the decision to take ("Decided whether to move or renovate"), or move the idea to `someday`.
4. Propose the wording. On agreement: `add_task` in the project with title `Done when: <state>` and label `goal`; put why and what is out of scope in the description with `update_task`.
5. Derive the next action from the gap between now and the goal.

A goal task is never a next action: it has no context label. Complete it just before `close_project`.

## Clarify

Go through the open tasks in `inbox` (`list_tasks` with `project: "inbox"`), oldest `created` first. Per item, give one proposal with title, context and destination, and wait for the answer. If several items are obvious, propose them together.

1. **Not actionable?** Move it to `someday`, or drop it: `complete_task`. For a repeating task, ask the user to delete it in the extension, because completing only moves it to the next date.
2. **More than one step?** Find the matching open project, or create one (see Finish before you start). No goal yet: define it first. Move the item there and make the first step the next action.
3. **Under two minutes?** Suggest doing it now, then complete it.
4. **Someone else's move?** Label it `waiting` and fill in who and since when.
5. **Otherwise** give it a context. A single action without a project stays in `inbox`; its context shows it has been clarified.

The inbox is empty when every open task in `inbox` has a context or `waiting`. Skip those on the next run.

## Weekly review

First collect everything with `list_projects` and `list_tasks`, then go through the phases. Show only what needs a decision, not whole lists.

1. **Get clear.** Ask what is still on the user's mind and add it to `inbox`. Then run Clarify.
2. **Get current.**
   - Overdue tasks (`filter: "overdue"`): do, change the date, or drop?
   - Next actions: is any of them done or no longer relevant?
   - `waiting`: propose a follow-up for anything older than a week.
   - Calendar: you cannot see it. Ask the user to look one week back and two weeks ahead for new tasks.
   - Goals: for each open project without a `goal` task, or with one you cannot answer yes or no to, run Define the goal. At most three per review; name the rest.
   - Projects: does the next action still move towards the goal? No next action or `waiting` task: propose one. Goal reached or no longer wanted? Propose `close_project`.
3. **Get creative.** Go through `someday`: start, keep or drop? Propose starting one only if every open project is waiting. Ask for new ideas.

End with one line: number of active and waiting projects, projects without a goal, next actions and waiting items.

## Now

Ask for place and time available if not given. Get the tasks for the matching contexts, for example `(@home | @call) & !#someday` for someone at home.

Suggest at most three: overdue and due today first, then priority, then what fits the time. Name the project goal each one serves. Estimate the duration from the title and say it is an estimate. Leave the choice to the user.
