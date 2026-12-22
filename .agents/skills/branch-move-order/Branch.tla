-------------------------- MODULE Branch --------------------------
CONSTANT Fault
VARIABLES scenario, op, pc, xp, xo, ap, ao, so, edited, size, stack, ok
vars == <<scenario, op, pc, xp, xo, ap, ao, so, edited, size, stack, ok>>

\* R is the root. S's parent stays R. X goes from under A to after A.
Init ==
  /\ scenario \in {"clean","partial","abortUndo","abortRedo","cycle","stale",
                   "order","parent","guardUndo","guardRedo"}
  /\ op = "move" /\ pc = "read"
  /\ xp = "A" /\ xo = 5 /\ ap = "R" /\ ao = 1 /\ so = 1
  /\ edited = FALSE /\ size = 0 /\ stack = "empty" /\ ok = FALSE

Undo == op = "undo"
Move == op = "move"
Loop == xp = "A" /\ ap = "X"
Hidden == Loop /\ op = "redo"
Mismatch == Undo /\ xo # 20 /\ Fault # "stale"
Empty == ~Move /\ stack # op
Blocked == Empty \/ Hidden \/ Mismatch

\* readKeys over the whole plan. No edits during these reads in this bound.
Read ==
  /\ pc = "read"
  /\ pc' = IF Blocked THEN "done" ELSE "X"
  /\ size' = IF Mismatch THEN 0 ELSE size
  /\ stack' = IF Mismatch THEN "empty" ELSE stack
  /\ UNCHANGED <<scenario, op, xp, xo, ap, ao, so, edited, ok>>

GuardCase == (Undo /\ scenario = "guardUndo") \/ (op = "redo" /\ scenario = "guardRedo")
Pending == ~edited /\
  ( (Move /\ pc = "X" /\ scenario \in {"order","parent"})
    \/ (Move /\ pc = "done" /\ scenario \in {"cycle","stale"})
    \/ (pc = "A" /\ GuardCase) )

Manual ==
  /\ Pending
  /\ edited' = TRUE
  /\ xp' = IF scenario = "parent" THEN "S" ELSE xp
  /\ xo' = IF scenario \in {"order","stale"} THEN 99 ELSE xo
  /\ ap' = IF scenario = "cycle" THEN "X" ELSE ap
  /\ ao' = IF GuardCase THEN 99 ELSE ao
  /\ UNCHANGED <<scenario, op, pc, so, size, stack, ok>>

\* Callback sees the latest value. Storage can reject its draft. There is no
\* other writer inside a single callback/save pair in these schedules.
Fail == pc = "A" /\
  ( (Move /\ scenario \in {"partial","cycle","stale","order","parent"})
    \/ (Undo /\ scenario = "abortUndo")
    \/ (op = "redo" /\ scenario = "abortRedo") )
Reject == pc = "A" /\ ~Move /\ ao # (IF Undo THEN 10 ELSE 1)
          /\ ~(Fault = "skip" /\ scenario = "guardUndo")
Stop == Fail \/ Reject
Last == pc = "S" \/ (~Move /\ size = 1)
Keep == Fault = "keep" /\ scenario = "abortUndo" /\ Undo /\ Fail
Misreport == Fault = "report" /\ scenario = "abortRedo" /\ Fail
BeforeX == IF scenario = "parent" THEN "S" ELSE "A"
BeforeOrder == IF scenario = "order" THEN 99 ELSE 5

Write ==
  /\ pc \in {"X","A","S"} /\ ~Pending
  /\ pc' = IF Stop \/ Last THEN "done" ELSE IF pc = "X" THEN "A" ELSE "S"
  /\ xp' = IF pc = "X" THEN (IF Undo THEN BeforeX ELSE "R") ELSE xp
  /\ xo' = IF pc = "X" THEN (IF Undo THEN BeforeOrder ELSE 20) ELSE xo
  /\ ao' = IF pc = "A" /\ ~Stop THEN (IF Undo THEN 1 ELSE 10) ELSE ao
  /\ so' = IF pc = "S" THEN (IF Undo THEN 1 ELSE 30) ELSE so
  /\ size' = IF Move /\ (Stop \/ Last) THEN (IF Stop THEN 1 ELSE 3)
             ELSE IF Stop /\ ~Keep /\ ~Misreport THEN 0 ELSE size
  /\ stack' = IF Stop /\ ~Move /\ ~Misreport THEN (IF Keep THEN stack ELSE "empty")
              ELSE IF Stop \/ Last THEN (IF Undo THEN "redo" ELSE "undo") ELSE stack
  /\ ok' = IF Stop THEN (Move \/ Misreport) ELSE Last
  /\ UNCHANGED <<scenario, op, ap, edited>>

Advance ==
  /\ pc = "done" /\ op # "redo" /\ ~Pending
  /\ op' = IF Move THEN "undo" ELSE "redo"
  /\ pc' = "read" /\ ok' = FALSE
  /\ UNCHANGED <<scenario, xp, xo, ap, ao, so, edited, size, stack>>

Terminal == pc = "done" /\ op = "redo"
Next == Read \/ Manual \/ Write \/ Advance \/ (Terminal /\ UNCHANGED vars)

Forest == ~Loop
OrderEdit == ~(scenario = "order" /\ edited) \/ xo = 99
ParentEdit == ~(scenario = "parent" /\ edited) \/ xp = "S"
AfterFailure == ~(scenario = "stale" /\ edited) \/ xo = 99
Callback == ~(scenario \in {"guardUndo","guardRedo"} /\ edited) \/ ao = 99
Cleared == ~(pc = "done" /\ ~Move /\ ~ok /\ ~Hidden) \/ (size = 0 /\ stack = "empty")
Reported == ~(pc = "done" /\ ((Undo /\ scenario = "abortUndo") \/
              (op = "redo" /\ scenario = "abortRedo"))) \/ ~ok
====================================================================
