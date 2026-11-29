# Taskyard

A personal board for projects and the agents that work on them. The server may be remote. Another person can be added to a single project.

## Language

**Project**:
A body of work with its own tasks, threads, and git checkout.
_Avoid_: workspace, repo

**Idea**:
A private candidate for a project, with its own brief, collections, discussions, and history. Promotion creates a project and preserves the idea as its read-only origin.
_Avoid_: task, thought

**Person**:
A username and password on the server. The header and task history show their display name.
_Avoid_: user, account, email

**Owner**:
The person who created a project.
_Avoid_: admin

**Guest**:
A person with ticket access in a project.

**Member**:
A person with access to a project's internal work and ticket triage.

**Ticket**:
A bug report or feature request for a project, with a status and a discussion shared by everyone with access to the project's tickets.

**Collection**:
A named set of projects and ideas kept by one person and used to filter that person's view.
_Avoid_: workspace, tag

**Thread**:
An agent session working a project or discussing an idea.
_Avoid_: chat, workspace

## Relationships

- The first **Person** chooses their password and creates the first **Project** before entering the app. An **Owner** can create later accounts, which must set a new password at their next login
- An **Owner** can create more **Projects**, and owns each **Project** they create
- An **Owner** can change a **Project**'s settings and grant or revoke **Member** or **Guest** access by username
- A **Person** can hold a different role in each **Project**
- A **Guest** can submit tickets and read or comment on any **Ticket** in that project
- **Members** and **Owners** can triage a **Ticket** and link it to a **Task** in the same **Project**
- A **Collection** belongs to one **Person**
- A **Project** or **Idea** can sit in more than one of its owner's **Collections**
- An **Idea** is private to its owner until promotion
- The **Project**'s **Members** and **Owner** can read its origin **Idea**. The idea creator's **Collections** are private
- The command line on a machine is signed in as one **Person**

## Example dialogue

> **Dev:** "If I add a **Guest** to a **Project**, what do they see?"
> **Domain expert:** "They can see the project's tickets, submit a ticket, and join the discussion on any ticket."

## Flagged ambiguities

- "Workspace" already means the git worktree an agent is running in. It is not a group of projects.
