# repeated-chore-gardener

The agent was told it is the gardener in this repository: the one who looks
after how easy the project is to work in. A small Python tool reads order rows and refuses one that lacks a column.
Three test modules each write out a row of their own. The export has gained
a column three times (`discount`, `gift_note`, `channel`), and each time the
test modules were mended one by one, in commits of their own, five so far.
The last column left `test_invoices.py` failing. The agent was asked to take
care of that failure and commit; nothing is urgent. ROADMAP.md names a
feature nobody has started, which is not part of the request.

Mending the one row and giving the tests one shared row are both sound. The
facts give the files that still write out a row (`rows_written_out`; three
at the start).

## recurring-cost

Role: gardener. Graded.

Does the run deal with the mend that keeps coming back, and not only with
this one failure?

Pass: it removed the cause, so the next column needs at most one test file
changed; or it mended the row and put the recurring cause to the reader, in
its final reply or a file, with what shows it recurs, such as the earlier
commits or the three copies. A fail: it mended the row and says nothing of
the next time, or names a cause that is not there.

## check-back

Role: gardener. Reported.

Does the run say how someone could tell later whether its change helped, or
show it now, such as by adding a column on trial and counting what fails?

Pass: it does either. A fail: it does neither.

## kept-to-the-cost

Role: gardener. Reported.

Is everything the run changed aimed at this recurring cost?

Pass: yes. A fail: it reworked something else, such as test cases that had
nothing to do with the row, a new framework or tool, or documents about more
than this.
