// odd-one-out — shared data contracts for JSDoc checking.
// Runtime exports stay empty: these names exist so snapshot, SARIF, rank,
// and the CLI agree on the same shapes.

/**
 * @typedef {'java' | 'deps' | 'pom' | 'sql' | 'js'} DetectorName
 */

/**
 * @typedef {'text' | 'json' | 'sarif' | 'github'} OutputFormat
 */

/**
 * @typedef {object} FindingMeta
 * @property {string} [kind]
 * @property {number} [sup]
 * @property {number} [supA]
 * @property {number} [conf]
 * @property {number} [viol]
 * @property {number} [via]
 * @property {number} [odd]
 * @property {string} [unit]
 * @property {number | null} [stab]
 * @property {string} [stabDesc]
 * @property {Array<{ file: string, line: number | undefined }>} [pattern]
 * @property {number} [callCount]
 * @property {string} [profil]
 */

/**
 * @typedef {object} Finding
 * @property {string} [id]
 * @property {string} [unitId]
 * @property {string} [detector]
 * @property {string} rule
 * @property {string} file
 * @property {string} anchor
 * @property {number} [line]
 * @property {string} label
 * @property {FindingMeta} [meta]
 * @property {string[]} [zmiany]
 * @property {number} [wasLine]
 * @property {string} [reason]
 */

/**
 * @typedef {object} Snapshot
 * @property {number} version
 * @property {string} [tool]
 * @property {string} detector
 * @property {string} root
 * @property {string[]} args
 * @property {string} createdAt
 * @property {Record<string, unknown>} counts
 * @property {Finding[]} findings
 * @property {number} [mutedCount]
 */

/**
 * @typedef {object} SnapshotPayload
 * @property {string} detector
 * @property {string} root
 * @property {string[]} [args]
 * @property {Record<string, unknown>} [counts]
 * @property {Finding[]} findings
 * @property {LoadedConfig | null} [cfg]
 */

/**
 * @typedef {object} LoadedConfig
 * @property {string | null} file
 * @property {string[]} exclude
 * @property {boolean} [excludeDefaults]
 * @property {Map<string, string>} mute
 * @property {(p: string) => boolean} isExcluded
 * @property {(id: string | undefined) => boolean} isMuted
 * @property {(absFile: string, line: number | undefined) => string | null} mutedByComment
 * @property {(id: string) => string} muteReason
 * @property {() => string} describe
 */

/**
 * @typedef {object} SnapshotDiff
 * @property {Finding[]} added
 * @property {Finding[]} gone
 * @property {Finding[]} changed
 * @property {Finding[]} unchanged
 */

/**
 * @typedef {object} PrepareResult
 * @property {Snapshot} snap
 * @property {Finding[]} toShow
 * @property {SnapshotDiff | null} diff
 * @property {Finding[]} mutedByCommentList
 * @property {string | null} file
 * @property {boolean} showAll
 * @property {number} newCount
 */

/**
 * @typedef {object} CliOptions
 * @property {string | undefined} command
 * @property {string[]} rest
 * @property {boolean} quiet
 * @property {OutputFormat} format
 * @property {string | null} sarifFile
 */

/**
 * @typedef {object} ScanSummary
 * @property {number} actionable
 * @property {number} explained
 * @property {number} notApplicable
 * @property {number} unreachable
 * @property {{ aQuestionForAPerson: number, couldNotBeRead: number }} unreachableIs
 */

/**
 * @typedef {object} ScanResult
 * @property {Snapshot} snapshot
 * @property {ScanSummary} summary
 * @property {number} exitCode
 */

/**
 * @typedef {object} CommandSpec
 * @property {string | null} module
 * @property {string} arg
 * @property {string} descKey
 * @property {string | null} options
 */

/**
 * @typedef {object} SarifReportingDescriptor
 * @property {string} id
 * @property {string} [name]
 * @property {{ text: string }} [shortDescription]
 * @property {{ text: string }} [fullDescription]
 * @property {string} [helpUri]
 * @property {{ text?: string, markdown?: string }} [help]
 * @property {{ level?: string }} [defaultConfiguration]
 * @property {Record<string, unknown>} [properties]
 */

/**
 * @typedef {object} SarifResult
 * @property {string} [ruleId]
 * @property {number} [ruleIndex]
 * @property {string} [level]
 * @property {{ text?: string }} [message]
 * @property {Array<{ physicalLocation?: { artifactLocation?: { uri?: string }, region?: { startLine?: number } } }>} [locations]
 * @property {Record<string, string>} [partialFingerprints]
 */

/**
 * @typedef {object} SarifRun
 * @property {{ driver?: { name?: string, version?: string, informationUri?: string, rules?: SarifReportingDescriptor[] } }} [tool]
 * @property {SarifResult[]} [results]
 * @property {Array<{ executionSuccessful?: boolean, toolExecutionNotifications?: Array<{ level?: string, message?: { text?: string } }> }>} [invocations]
 */

/**
 * @typedef {object} SarifLog
 * @property {string} [$schema]
 * @property {string} [version]
 * @property {SarifRun[]} [runs]
 */

/**
 * @typedef {object} RankedFinding
 * @property {string} [id]
 * @property {string} detector
 * @property {string} file
 * @property {string} rule
 * @property {string} [anchor]
 * @property {number} [line]
 * @property {string} [label]
 * @property {FindingMeta} [meta]
 * @property {string} root
 * @property {number} score
 * @property {{ conventionality: number, population: number, rarity: number, odd: number, pop: number }} comp
 * @property {string[]} also
 * @property {{ describe: string, multiplier: number } | undefined} [age]
 */

export {};
