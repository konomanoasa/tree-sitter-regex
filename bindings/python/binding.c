#include <Python.h>

typedef struct TSLanguage TSLanguage;

const TSLanguage *tree_sitter_cmake_regex(void);
const TSLanguage *tree_sitter_cpp_regex(void);
const TSLanguage *tree_sitter_el_regex(void);
const TSLanguage *tree_sitter_go_regex(void);
const TSLanguage *tree_sitter_js_regex(void);
const TSLanguage *tree_sitter_lua_pattern(void);
const TSLanguage *tree_sitter_pcre2(void);
const TSLanguage *tree_sitter_posix_ere(void);
const TSLanguage *tree_sitter_py_regex(void);
const TSLanguage *tree_sitter_rs_regex(void);

static PyObject *language_cmake_regex(PyObject *self, PyObject *args) {
  (void)self;
  (void)args;
  return PyCapsule_New(
    (void *)tree_sitter_cmake_regex(),
    "tree_sitter.Language",
    NULL
  );
}

static PyObject *language_cpp_regex(PyObject *self, PyObject *args) {
  (void)self;
  (void)args;
  return PyCapsule_New(
    (void *)tree_sitter_cpp_regex(),
    "tree_sitter.Language",
    NULL
  );
}

static PyObject *language_el_regex(PyObject *self, PyObject *args) {
  (void)self;
  (void)args;
  return PyCapsule_New(
    (void *)tree_sitter_el_regex(),
    "tree_sitter.Language",
    NULL
  );
}

static PyObject *language_go_regex(PyObject *self, PyObject *args) {
  (void)self;
  (void)args;
  return PyCapsule_New(
    (void *)tree_sitter_go_regex(),
    "tree_sitter.Language",
    NULL
  );
}

static PyObject *language_js_regex(PyObject *self, PyObject *args) {
  (void)self;
  (void)args;
  return PyCapsule_New(
    (void *)tree_sitter_js_regex(),
    "tree_sitter.Language",
    NULL
  );
}

static PyObject *language_lua_pattern(PyObject *self, PyObject *args) {
  (void)self;
  (void)args;
  return PyCapsule_New(
    (void *)tree_sitter_lua_pattern(),
    "tree_sitter.Language",
    NULL
  );
}

static PyObject *language_pcre2(PyObject *self, PyObject *args) {
  (void)self;
  (void)args;
  return PyCapsule_New(
    (void *)tree_sitter_pcre2(),
    "tree_sitter.Language",
    NULL
  );
}

static PyObject *language_posix_ere(PyObject *self, PyObject *args) {
  (void)self;
  (void)args;
  return PyCapsule_New(
    (void *)tree_sitter_posix_ere(),
    "tree_sitter.Language",
    NULL
  );
}

static PyObject *language_py_regex(PyObject *self, PyObject *args) {
  (void)self;
  (void)args;
  return PyCapsule_New(
    (void *)tree_sitter_py_regex(),
    "tree_sitter.Language",
    NULL
  );
}

static PyObject *language_rs_regex(PyObject *self, PyObject *args) {
  (void)self;
  (void)args;
  return PyCapsule_New(
    (void *)tree_sitter_rs_regex(),
    "tree_sitter.Language",
    NULL
  );
}

static PyMethodDef methods[] = {
  {"language_cmake_regex",
    language_cmake_regex,
    METH_NOARGS,
    "Return the cmake_regex language capsule."},
  {"language_cpp_regex",
    language_cpp_regex,
    METH_NOARGS,
    "Return the cpp_regex language capsule."},
  {"language_el_regex",
    language_el_regex,
    METH_NOARGS,
    "Return the el_regex language capsule."},
  {"language_go_regex",
    language_go_regex,
    METH_NOARGS,
    "Return the go_regex language capsule."},
  {"language_js_regex",
    language_js_regex,
    METH_NOARGS,
    "Return the js_regex language capsule."},
  {"language_lua_pattern",
    language_lua_pattern,
    METH_NOARGS,
    "Return the lua_pattern language capsule."},
  {"language_pcre2",
    language_pcre2,
    METH_NOARGS,
    "Return the pcre2 language capsule."},
  {"language_posix_ere",
    language_posix_ere,
    METH_NOARGS,
    "Return the posix_ere language capsule."},
  {"language_py_regex",
    language_py_regex,
    METH_NOARGS,
    "Return the py_regex language capsule."},
  {"language_rs_regex",
    language_rs_regex,
    METH_NOARGS,
    "Return the rs_regex language capsule."},
  {NULL, NULL, 0, NULL},
};

static struct PyModuleDef module = {
  PyModuleDef_HEAD_INIT,
  .m_name = "binding",
  .m_size = -1,
  .m_methods = methods,
};

PyMODINIT_FUNC PyInit_binding(void) {
  return PyModule_Create(&module);
}
