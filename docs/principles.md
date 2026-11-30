# Product principles

These rules win over any feature that would contradict them. Changing them requires a
written decision in `docs/decisions/`.

1. **The data belongs to the restaurant owner.** They can export all their documents and data
   at any time in open formats (ZIP, CSV). Deletion is real, backups included once their
   rotation period has passed.
2. **Zero data entry by default.** Every feature works without manual input; the owner
   corrects, they do not fill in. A feature that requires input must justify it.
3. **Transparent advice.** Every piece of advice cites its sources (documents, periods, numbers)
   and separates estimates from verified figures. No recommendation without a traceable number.
4. **AI reads and explains, code computes.** No amount, margin or suggested price is produced by
   a model: they come from deterministic, tested functions.
5. **No personal data about the restaurant's customers.** Aggregates only (sales per dish,
   average ticket).
6. **We never sell data.** Cross-restaurant statistics are anonymized (at least 5 restaurants
   per aggregate), opt-in, and benefit the restaurant owners.
7. **Neutrality towards suppliers.** No supplier payment may influence a ranking, a comparison
   or a piece of advice.
8. **Frugality.** As few services as possible, hosted in Europe, portable from one provider to
   another.
