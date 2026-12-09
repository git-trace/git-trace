// Word lists of the languages the highlighter knows: keywords and built-in types. Each list is a
// space-separated string, turned into a Set once when a language is built.

const words = (list: string): ReadonlySet<string> => new Set(list.split(/\s+/).filter(Boolean))

const JS_KEYWORDS =
  'as async await break case catch class const continue debugger default delete do else enum export extends ' +
  'false finally for from function get if implements import in instanceof interface let new null of package ' +
  'private protected public return set static super switch this throw true try typeof undefined var void ' +
  'while with yield'
const TS_KEYWORDS =
  ' abstract declare keyof namespace readonly satisfies type infer is override accessor unique module'
const JS_TYPES =
  'Array Boolean Date Error Function Map Number Object Promise Proxy RegExp Set String Symbol WeakMap ' +
  'WeakSet BigInt Record Partial Required Readonly Pick Omit Awaited'
const TS_TYPES = ' any bigint boolean never number object string symbol unknown void'

export const jsKeywords = (ts: boolean): ReadonlySet<string> =>
  words(JS_KEYWORDS + (ts ? TS_KEYWORDS : ''))
export const jsTypes = (ts: boolean): ReadonlySet<string> => words(JS_TYPES + (ts ? TS_TYPES : ''))

export const PYTHON_KEYWORDS = words(
  'and as assert async await break class continue def del elif else except finally for from global if import ' +
    'in is lambda nonlocal not or pass raise return try while with yield True False None self cls match case',
)
export const PYTHON_TYPES = words(
  'int str float bool list dict set tuple bytes object type frozenset complex range Exception',
)

export const GO_KEYWORDS = words(
  'break case chan const continue default defer else fallthrough for func go goto if import interface map ' +
    'package range return select struct switch type var true false nil iota',
)
export const GO_TYPES = words(
  'bool byte complex64 complex128 error float32 float64 int int8 int16 int32 int64 rune string uint uint8 ' +
    'uint16 uint32 uint64 uintptr any comparable',
)

export const RUST_KEYWORDS = words(
  'as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod ' +
    'move mut pub ref return self Self static struct super trait true type unsafe use where while',
)
export const RUST_TYPES = words(
  'bool char f32 f64 i8 i16 i32 i64 i128 isize u8 u16 u32 u64 u128 usize str String Vec Option Result Box ' +
    'Rc Arc HashMap HashSet BTreeMap',
)

const C_COMMON =
  'break case catch class const continue default do else enum extends false final finally for goto if ' +
  'implements import interface new null private protected public return static struct super switch this ' +
  'throw throws true try typedef union using var void volatile while'
export const JAVA_KEYWORDS = words(
  C_COMMON +
    ' abstract assert instanceof native package record sealed synchronized transient permits yield',
)
export const JAVA_TYPES = words(
  'boolean byte char double float int long short String Object Integer Long Double Boolean List Map Set Optional',
)
export const KOTLIN_KEYWORDS = words(
  'as break by class companion const constructor continue data do else enum false finally for fun if in ' +
    'init inline interface internal is lateinit null object open override package private protected public ' +
    'return sealed super this throw true try typealias val var when where while suspend',
)
export const KOTLIN_TYPES = words(
  'Any Boolean Byte Char Double Float Int Long Nothing Short String Unit List Map Set Array',
)
export const C_KEYWORDS = words(
  C_COMMON + ' auto extern inline register restrict sizeof signed unsigned _Bool defined',
)
export const C_TYPES = words(
  'char double float int long short size_t ssize_t bool uint8_t uint16_t uint32_t uint64_t int8_t int16_t ' +
    'int32_t int64_t FILE NULL',
)
export const CPP_KEYWORDS = words(
  C_COMMON +
    ' auto constexpr delete explicit extern friend inline mutable namespace nullptr operator override ' +
    'sizeof static_cast dynamic_cast reinterpret_cast const_cast template typename virtual noexcept',
)
export const CPP_TYPES = words(
  'bool char double float int long short signed unsigned wchar_t size_t string vector map set unique_ptr ' +
    'shared_ptr optional nullptr_t std',
)
export const CSHARP_KEYWORDS = words(
  C_COMMON +
    ' abstract as async await base checked delegate event explicit foreach get in internal is lock namespace ' +
    'operator out override params readonly ref sealed set stackalloc unchecked unsafe virtual yield',
)
export const CSHARP_TYPES = words(
  'bool byte char decimal double dynamic float int long object sbyte short string uint ulong ushort Task List ' +
    'Dictionary IEnumerable',
)

export const SHELL_KEYWORDS = words(
  'if then else elif fi for while until do done case esac in function select time return exit break continue ' +
    'local export declare readonly unset set shift source alias eval exec trap true false',
)

export const CSS_KEYWORDS = words('important inherit initial unset none auto and or not only')

export const DATA_KEYWORDS = words('true false null yes no on off True False Null ~')
