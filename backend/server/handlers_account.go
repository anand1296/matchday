package server

import (
	"context"
	"encoding/json"
	"net/http"
	"regexp"
	"strings"

	"github.com/anand1296/matchday/backend/auth"
	"github.com/anand1296/matchday/backend/store"
	"github.com/anand1296/matchday/catalog"
)

func (s *Server) bootstrap(w http.ResponseWriter, r *http.Request) error {
	custom, err := store.ListCustomSports(r.Context(), s.store.DB())
	if err != nil {
		return err
	}
	defs := make([]json.RawMessage, 0, len(custom))
	for _, c := range custom {
		defs = append(defs, c.Def)
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": userFrom(r.Context()), "customSports": defs})
	return nil
}

type signUpInput struct {
	identityInput
	Password string        `json:"password"`
	Sports   []sportRating `json:"sports"`
}

func (s *Server) startSession(w http.ResponseWriter, r *http.Request, userID string) error {
	token, hash, err := auth.NewToken()
	if err != nil {
		return err
	}
	expires := s.now().Add(s.cfg.SessionTTL)
	if err := store.CreateSession(r.Context(), s.store.DB(), hash, userID, expires); err != nil {
		return err
	}
	s.setSessionCookie(w, r, token, expires)
	return nil
}

func (s *Server) signUp(w http.ResponseWriter, r *http.Request) error {
	if !s.signups.allow(s.clientIP(r), s.now()) {
		return newErr(http.StatusTooManyRequests, "rate_limited", "Too many sign-ups from this connection. Try again later.")
	}
	var in signUpInput
	if err := decode(w, r, smallBody, &in); err != nil {
		return err
	}
	id, aerr := validateIdentity(in.identityInput, s.now())
	if aerr != nil {
		return aerr
	}
	if msg := passwordProblem(in.Password, id.Username); msg != "" {
		return invalid(msg)
	}
	sports, err := s.allSports(r.Context(), s.store.DB())
	if err != nil {
		return err
	}
	ratings, aerr := validateRatings(in.Sports, sports)
	if aerr != nil {
		return aerr
	}
	raw, err := json.Marshal(append([]sportRating{}, ratings...))
	if err != nil {
		return err
	}
	hash, err := auth.HashPassword(in.Password)
	if err != nil {
		return err
	}
	user := &store.User{PasswordHash: hash,
		ID: auth.ID("u", 10), Name: id.Name, Username: id.Username, DOB: id.DOB, Email: id.Email, Phone: id.Phone,
		CreatedAt: s.now().UTC(), Sports: raw, Role: s.newAccountRole(r.Context(), id.Username),
	}
	if err := store.CreateUser(r.Context(), s.store.DB(), user); err != nil {
		if err == store.ErrConflict {
			return newErr(http.StatusConflict, "conflict", "That username is taken. Try another.")
		}
		return err
	}
	if err := s.startSession(w, r, user.ID); err != nil {
		return err
	}
	writeJSON(w, http.StatusCreated, user)
	return nil
}

func (s *Server) logIn(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Username string `json:"username"`
		Password string `json:"password"`
		// DOB is only used once, by an account created before passwords existed, to prove it is theirs
		// while they set their first password.
		DOB string `json:"dob"`
	}
	if err := decode(w, r, smallBody, &in); err != nil {
		return err
	}
	username := normaliseUsername(in.Username)
	now := s.now()
	// Throttle per address and per username, so one username can't be ground through from many addresses.
	if !s.logins.allow("ip:"+s.clientIP(r), now) || !s.logins.allow("user:"+username, now) {
		return newErr(http.StatusTooManyRequests, "rate_limited", "Too many sign-in attempts. Try again in a while.")
	}
	badLogin := newErr(http.StatusUnauthorized, "invalid_login", "We couldn't sign you in with that username and password.")
	if len(in.Password) > 1024 {
		return badLogin
	}
	user, err := store.UserByUsername(r.Context(), s.store.DB(), username)
	if err == store.ErrNotFound {
		auth.BurnPasswordCheck(in.Password)
		return badLogin
	}
	if err != nil {
		return err
	}
	hash, err := store.PasswordHash(r.Context(), s.store.DB(), user.ID)
	if err != nil {
		return err
	}
	if hash != "" {
		if !auth.CheckPassword(in.Password, hash) {
			return badLogin
		}
	} else {
		// An account from before passwords: their date of birth, once, lets them set a password.
		if in.DOB != user.DOB {
			auth.BurnPasswordCheck(in.Password)
			return newErr(http.StatusUnauthorized, "invalid_login", "We couldn't sign you in. If you joined before passwords existed, tick \"I don't have a password yet\" and add your date of birth.")
		}
		if msg := passwordProblem(in.Password, user.Username); msg != "" {
			return invalid(msg)
		}
		newHash, err := auth.HashPassword(in.Password)
		if err != nil {
			return err
		}
		if err := store.SetPasswordHash(r.Context(), s.store.DB(), user.ID, newHash); err != nil {
			return err
		}
	}
	if user.Role != store.RoleSuperadmin && s.claimsSuperadmin(r.Context(), user.Username) {
		if err := store.SetRole(r.Context(), s.store.DB(), user.ID, store.RoleSuperadmin); err != nil {
			return err
		}
		user.Role = store.RoleSuperadmin
	}
	_ = store.PurgeExpiredSessions(r.Context(), s.store.DB())
	if err := s.startSession(w, r, user.ID); err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, user)
	return nil
}

func (s *Server) changePassword(w http.ResponseWriter, r *http.Request) error {
	user, err := requireUser(r)
	if err != nil {
		return err
	}
	var in struct {
		Current string `json:"current"`
		New     string `json:"new"`
	}
	if err := decode(w, r, smallBody, &in); err != nil {
		return err
	}
	if !s.logins.allow("pw:"+user.ID, s.now()) {
		return newErr(http.StatusTooManyRequests, "rate_limited", "Too many attempts. Try again in a while.")
	}
	hash, err := store.PasswordHash(r.Context(), s.store.DB(), user.ID)
	if err != nil {
		return err
	}
	if len(in.Current) > 1024 || !auth.CheckPassword(in.Current, hash) {
		return newErr(http.StatusForbidden, "invalid_login", "Your current password isn't right.")
	}
	if msg := passwordProblem(in.New, user.Username); msg != "" {
		return invalid(msg)
	}
	newHash, err := auth.HashPassword(in.New)
	if err != nil {
		return err
	}
	if err := store.SetPasswordHash(r.Context(), s.store.DB(), user.ID, newHash); err != nil {
		return err
	}
	writeNoContent(w)
	return nil
}

func (s *Server) logOut(w http.ResponseWriter, r *http.Request) error {
	if token := sessionToken(r); token != "" {
		if err := store.DeleteSession(r.Context(), s.store.DB(), auth.Hash(token)); err != nil {
			return err
		}
	}
	s.clearSessionCookie(w, r)
	writeNoContent(w)
	return nil
}

func (s *Server) updateProfile(w http.ResponseWriter, r *http.Request) error {
	user, err := requireUser(r)
	if err != nil {
		return err
	}
	// Absent fields stay as they are; explicit null clears email/phone.
	var in map[string]json.RawMessage
	if err := decode(w, r, smallBody, &in); err != nil {
		return err
	}
	merged := identityInput{Name: user.Name, Username: user.Username, DOB: user.DOB, Email: user.Email, Phone: user.Phone}
	if v, ok := in["name"]; ok {
		if err := json.Unmarshal(v, &merged.Name); err != nil {
			return invalid("Enter your name (up to 60 characters).")
		}
	}
	for key, dst := range map[string]**string{"email": &merged.Email, "phone": &merged.Phone} {
		if v, ok := in[key]; ok {
			var p *string
			if err := json.Unmarshal(v, &p); err != nil {
				return invalid("That " + key + " doesn't look right.")
			}
			*dst = p
		}
	}
	id, aerr := validateIdentity(merged, s.now())
	if aerr != nil {
		return aerr
	}
	if err := store.UpdateProfile(r.Context(), s.store.DB(), user.ID, id.Name, id.Email, id.Phone); err != nil {
		return err
	}
	updated, err := store.UserByID(r.Context(), s.store.DB(), user.ID)
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, updated)
	return nil
}

func (s *Server) saveSports(w http.ResponseWriter, r *http.Request) error {
	user, err := requireUser(r)
	if err != nil {
		return err
	}
	var in struct {
		Sports []sportRating `json:"sports"`
	}
	if err := decode(w, r, smallBody, &in); err != nil {
		return err
	}
	sports, err := s.allSports(r.Context(), s.store.DB())
	if err != nil {
		return err
	}
	ratings, aerr := validateRatings(in.Sports, sports)
	if aerr != nil {
		return aerr
	}
	raw, err := json.Marshal(append([]sportRating{}, ratings...))
	if err != nil {
		return err
	}
	if err := store.SetUserSports(r.Context(), s.store.DB(), user.ID, raw); err != nil {
		return err
	}
	updated, err := store.UserByID(r.Context(), s.store.DB(), user.ID)
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, updated)
	return nil
}

func (s *Server) deleteAccount(w http.ResponseWriter, r *http.Request) error {
	user, err := requireUser(r)
	if err != nil {
		return err
	}
	if err := s.store.InTx(r.Context(), func(tx store.DBTX) error { return store.DeleteUser(r.Context(), tx, user.ID) }); err != nil {
		return err
	}
	s.clearSessionCookie(w, r)
	writeNoContent(w)
	return nil
}

// ------------------------------------------------------------- custom games

var nonSlug = regexp.MustCompile(`[^a-z0-9]+`)

func slugify(name string) string {
	return strings.Trim(nonSlug.ReplaceAllString(strings.ToLower(name), "-"), "-")
}

func (s *Server) createSport(w http.ResponseWriter, r *http.Request) error {
	user, err := requireUser(r)
	if err != nil {
		return err
	}
	var def map[string]json.RawMessage
	if err := decode(w, r, smallBody, &def); err != nil {
		return err
	}
	var name string
	if err := json.Unmarshal(def["name"], &name); err != nil {
		return invalid("Give the game a name (up to 40 characters).")
	}
	name = cleanText(name, 40)
	slug := slugify(name)
	if name == "" || slug == "" {
		return invalid("Give the game a name (up to 40 characters).")
	}
	id := "custom-" + slug
	nameJSON, _ := json.Marshal(name)
	def["id"], def["name"] = json.RawMessage(`"`+id+`"`), nameJSON
	def["builtin"] = json.RawMessage(`false`)
	createdBy, _ := json.Marshal(user.ID)
	def["createdBy"] = createdBy
	raw, err := json.Marshal(def)
	if err != nil {
		return err
	}
	parsed, err := catalog.ParseSport(raw)
	if err != nil {
		return invalid("That game definition isn't valid.")
	}
	if len(parsed.ParticipantKind) == 0 {
		return invalid("Choose who can play (singles, doubles or teams).")
	}
	if len(parsed.Formats) == 0 {
		return invalid("Choose at least one tournament format.")
	}
	sports, err := s.allSports(r.Context(), s.store.DB())
	if err != nil {
		return err
	}
	for _, existing := range sports {
		if existing.ID == id || strings.EqualFold(existing.Name, name) {
			return newErr(http.StatusConflict, "conflict", "A game with that name already exists.")
		}
	}
	if err := store.CreateCustomSport(r.Context(), s.store.DB(), &store.CustomSport{ID: id, Name: name, CreatedBy: user.ID, Def: raw}); err != nil {
		if err == store.ErrConflict {
			return newErr(http.StatusConflict, "conflict", "A game with that name already exists.")
		}
		return err
	}
	writeJSON(w, http.StatusCreated, json.RawMessage(raw))
	return nil
}

func (s *Server) deleteSport(w http.ResponseWriter, r *http.Request) error {
	user, err := requireUser(r)
	if err != nil {
		return err
	}
	id := r.PathValue("id")
	err = s.store.InTx(r.Context(), func(tx store.DBTX) error {
		sport, err := store.GetCustomSport(r.Context(), tx, id)
		if err != nil {
			return newErr(http.StatusNotFound, "not_found", "Game not found.")
		}
		if sport.CreatedBy != user.ID {
			return newErr(http.StatusForbidden, "forbidden", "Only its creator can delete this game.")
		}
		used, err := store.SportInUse(r.Context(), tx, id)
		if err != nil {
			return err
		}
		if used {
			return newErr(http.StatusConflict, "conflict", "Tournaments use this game, so it can't be deleted.")
		}
		return store.DeleteCustomSport(r.Context(), tx, id)
	})
	if err != nil {
		return err
	}
	writeNoContent(w)
	return nil
}

func (s *Server) isSuperadmin(username string) bool {
	return s.cfg.SuperadminUsername != "" && username == s.cfg.SuperadminUsername
}

// roleFor is the role a brand-new account gets.
func (s *Server) roleFor(username string) string {
	if s.isSuperadmin(username) {
		return store.RoleSuperadmin
	}
	return store.RoleUser
}

// ------------------------------------------------------------------ people

func requireSuperadmin(r *http.Request) (*store.User, error) {
	user, err := requireUser(r)
	if err != nil {
		return nil, err
	}
	if user.Role != store.RoleSuperadmin {
		return nil, newErr(http.StatusForbidden, "forbidden", "Only the super admin can do that.")
	}
	return user, nil
}

func (s *Server) listPeople(w http.ResponseWriter, r *http.Request) error {
	if _, err := requireSuperadmin(r); err != nil {
		return err
	}
	people, err := store.ListPeople(r.Context(), s.store.DB())
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, people)
	return nil
}

func (s *Server) setRole(w http.ResponseWriter, r *http.Request) error {
	if _, err := requireSuperadmin(r); err != nil {
		return err
	}
	var in struct {
		Role string `json:"role"`
	}
	if err := decode(w, r, smallBody, &in); err != nil {
		return err
	}
	if in.Role != store.RoleUser && in.Role != store.RoleAdmin {
		return invalid("Roles you can give are \"user\" and \"admin\".")
	}
	var person *store.Person
	err := s.store.InTx(r.Context(), func(tx store.DBTX) error {
		target, err := store.PersonByID(r.Context(), tx, r.PathValue("userId"))
		if err != nil {
			return newErr(http.StatusNotFound, "not_found", "No such person.")
		}
		if target.Role == store.RoleSuperadmin {
			return invalid("The super admin's role can't be changed.")
		}
		if err := store.SetRole(r.Context(), tx, target.ID, in.Role); err != nil {
			return err
		}
		target.Role = in.Role
		person = target
		return nil
	})
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, person)
	return nil
}

// claimsSuperadmin is true when username is the configured one and no superadmin exists yet, so a
// username freed by renaming the superadmin can never be used to take the role over.
func (s *Server) claimsSuperadmin(ctx context.Context, username string) bool {
	if !s.isSuperadmin(username) {
		return false
	}
	exists, err := store.HasSuperadmin(ctx, s.store.DB())
	return err == nil && !exists
}

func (s *Server) newAccountRole(ctx context.Context, username string) string {
	if s.claimsSuperadmin(ctx, username) {
		return store.RoleSuperadmin
	}
	return store.RoleUser
}

// ------------------------------------------------- people: super admin tools

func (s *Server) createPerson(w http.ResponseWriter, r *http.Request) error {
	if _, err := requireSuperadmin(r); err != nil {
		return err
	}
	var in signUpInput
	if err := decode(w, r, smallBody, &in); err != nil {
		return err
	}
	id, aerr := validateIdentity(in.identityInput, s.now())
	if aerr != nil {
		return aerr
	}
	if msg := passwordProblem(in.Password, id.Username); msg != "" {
		return invalid(msg)
	}
	hash, err := auth.HashPassword(in.Password)
	if err != nil {
		return err
	}
	user := &store.User{
		ID: auth.ID("u", 10), Name: id.Name, Username: id.Username, DOB: id.DOB, Email: id.Email, Phone: id.Phone,
		CreatedAt: s.now().UTC(), Sports: json.RawMessage(`[]`), Role: store.RoleUser, PasswordHash: hash,
	}
	if err := store.CreateUser(r.Context(), s.store.DB(), user); err != nil {
		if err == store.ErrConflict {
			return newErr(http.StatusConflict, "conflict", "That username is taken. Try another.")
		}
		return err
	}
	person, err := store.PersonByID(r.Context(), s.store.DB(), user.ID)
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusCreated, person)
	return nil
}

func (s *Server) resetPassword(w http.ResponseWriter, r *http.Request) error {
	me, err := requireSuperadmin(r)
	if err != nil {
		return err
	}
	var in struct {
		Password string `json:"password"`
	}
	if err := decode(w, r, smallBody, &in); err != nil {
		return err
	}
	target, err := store.PersonByID(r.Context(), s.store.DB(), r.PathValue("userId"))
	if err != nil {
		return newErr(http.StatusNotFound, "not_found", "No such person.")
	}
	if msg := passwordProblem(in.Password, target.Username); msg != "" {
		return invalid(msg)
	}
	hash, err := auth.HashPassword(in.Password)
	if err != nil {
		return err
	}
	err = s.store.InTx(r.Context(), func(tx store.DBTX) error {
		if err := store.SetPasswordHash(r.Context(), tx, target.ID, hash); err != nil {
			return err
		}
		if target.ID == me.ID {
			return nil // keep the admin's own session
		}
		return store.DeleteUserSessions(r.Context(), tx, target.ID)
	})
	if err != nil {
		return err
	}
	writeNoContent(w)
	return nil
}

func (s *Server) renamePerson(w http.ResponseWriter, r *http.Request) error {
	me, err := requireSuperadmin(r)
	if err != nil {
		return err
	}
	var in struct {
		Username string `json:"username"`
	}
	if err := decode(w, r, smallBody, &in); err != nil {
		return err
	}
	username := normaliseUsername(in.Username)
	if !usernameRE.MatchString(username) {
		return invalid("Usernames are 3-24 letters, numbers, dots, dashes or underscores.")
	}
	target, err := store.PersonByID(r.Context(), s.store.DB(), r.PathValue("userId"))
	if err != nil {
		return newErr(http.StatusNotFound, "not_found", "No such person.")
	}
	err = s.store.InTx(r.Context(), func(tx store.DBTX) error {
		if err := store.RenameUser(r.Context(), tx, target.ID, username); err != nil {
			return err
		}
		if target.ID == me.ID {
			return nil
		}
		return store.DeleteUserSessions(r.Context(), tx, target.ID)
	})
	if err == store.ErrConflict {
		return newErr(http.StatusConflict, "conflict", "That username is taken. Try another.")
	}
	if err != nil {
		return err
	}
	target.Username = username
	writeJSON(w, http.StatusOK, target)
	return nil
}

func (s *Server) deletePerson(w http.ResponseWriter, r *http.Request) error {
	me, err := requireSuperadmin(r)
	if err != nil {
		return err
	}
	id := r.PathValue("userId")
	if id == me.ID {
		return invalid("The super admin's own account can't be deleted here.")
	}
	target, err := store.PersonByID(r.Context(), s.store.DB(), id)
	if err != nil {
		return newErr(http.StatusNotFound, "not_found", "No such person.")
	}
	if target.Role == store.RoleSuperadmin {
		return invalid("The super admin's account can't be deleted.")
	}
	if err := s.store.InTx(r.Context(), func(tx store.DBTX) error { return store.DeleteUser(r.Context(), tx, id) }); err != nil {
		return err
	}
	writeNoContent(w)
	return nil
}
