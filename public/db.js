// Study history stored in Supabase. Each browser signs in as an anonymous user,
// and database rules only let that user see and change their own rows.
// The publishable key below is meant to be public; the rules are what protect the data.

const SUPABASE_URL = "https://ywsztvgpakifzamwpimx.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_RdFemAJOUFYn0Dc7rubeWg_5AulW4lu";

const History = (() => {
  const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
  const FIELDS = "id, title, file_name, flashcards, keywords, quiz, created_at, updated_at";
  let ready = null;

  // Reuses this browser's anonymous user, or creates one the first time.
  function ensureUser() {
    if (!ready) {
      ready = (async () => {
        const { data } = await client.auth.getSession();
        if (data.session) return data.session.user;
        const { data: signIn, error } = await client.auth.signInAnonymously();
        if (error) throw error;
        return signIn.user;
      })().catch((err) => {
        ready = null; // let a later call try again
        throw err;
      });
    }
    return ready;
  }

  function check({ data, error }) {
    if (error) throw error;
    return data;
  }

  // Lets the sidebar refresh whenever the history changes.
  function changed() {
    window.dispatchEvent(new CustomEvent("history-changed"));
  }

  return {
    ensureUser,

    async list() {
      await ensureUser();
      return check(
        await client.from("study_sets").select("id, title, updated_at").order("updated_at", { ascending: false }).limit(100),
      );
    },

    async get(id) {
      await ensureUser();
      return check(await client.from("study_sets").select(FIELDS).eq("id", id).maybeSingle());
    },

    async create(row) {
      await ensureUser();
      const data = check(await client.from("study_sets").insert(row).select(FIELDS).single());
      changed();
      return data;
    },

    async update(id, fields) {
      await ensureUser();
      const data = check(await client.from("study_sets").update(fields).eq("id", id).select(FIELDS).single());
      changed();
      return data;
    },

    async remove(id) {
      await ensureUser();
      check(await client.from("study_sets").delete().eq("id", id));
      changed();
    },
  };
})();
