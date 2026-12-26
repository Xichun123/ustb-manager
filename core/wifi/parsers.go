package wifi

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"time"

	"ustb-manager/core/domain"
)

var (
	csrfTokenRe = regexp.MustCompile(`(?i)(?:ajaxCsrfToken|csrfToken)["']?\s*[:=]\s*(?:["']\s*\+\s*)?["']([A-Za-z0-9_-]{8,128})["']`)
	macCleanRe  = regexp.MustCompile(`[^0-9A-Fa-f]`)
)

// ParseAccount extracts campus network account info from dashboard HTML (window.user balanced-brace JSON).
func ParseAccount(htmlStr string) *domain.WifiAccount {
	rawJSON := ExtractWindowUserJSON(htmlStr)
	if rawJSON == "" {
		return nil
	}
	var m map[string]any
	if err := json.Unmarshal([]byte(rawJSON), &m); err != nil {
		return nil
	}
	status := strVal(m["userStatus"])
	if status == "" {
		status = "正常"
	}
	pkg := strVal(m["packageName"])
	if pkg == "" {
		pkg = strVal(m["groupName"])
	}
	if pkg == "" {
		pkg = "校园网"
	}
	acc := strVal(m["userName"])
	if acc == "" {
		acc = strVal(m["account"])
	}
	return &domain.WifiAccount{
		Account:         acc,
		BalanceYuan:     floatVal(m["leftMoney"]),
		UsedFlowMB:      floatVal(m["useFlow"]),
		AvailableFlowMB: floatPtrVal(m["leftFlow"]),
		StatusText:      status,
		IsNormal:        strings.Contains(status, "正常") || status == "0",
		PackageName:     pkg,
		ExpireDate:      strVal(m["expireDate"]),
	}
}

// ExtractWindowUserJSON extracts the balanced-brace JSON object passed into `window.user = (function(){...})({...})`.
func ExtractWindowUserJSON(htmlStr string) string {
	anchor := strings.Index(htmlStr, "window.user")
	if anchor < 0 {
		return ""
	}
	searchFrom := anchor
	if idx := strings.Index(htmlStr[anchor:], "})("); idx >= 0 {
		searchFrom = anchor + idx + 3
	}
	relStart := strings.IndexByte(htmlStr[searchFrom:], '{')
	if relStart < 0 {
		return ""
	}
	start := searchFrom + relStart
	depth := 0
	inStr := false
	var quote byte
	escaped := false

	for i := start; i < len(htmlStr); i++ {
		ch := htmlStr[i]
		if inStr {
			if escaped {
				escaped = false
			} else if ch == '\\' {
				escaped = true
			} else if ch == quote {
				inStr = false
			}
			continue
		}
		switch ch {
		case '"', '\'':
			inStr = true
			quote = ch
		case '{':
			depth++
		case '}':
			depth--
			if depth == 0 {
				return htmlStr[start : i+1]
			}
		}
	}
	return ""
}

// ParseOnlineDevices parses JSON array or rows wrapper of online devices.
func ParseOnlineDevices(raw string) []domain.WifiOnlineDevice {
	rows := extractRows(raw)
	out := make([]domain.WifiOnlineDevice, 0, len(rows))
	for _, m := range rows {
		down := floatVal(m["downFlow"])
		up := floatVal(m["upFlow"])
		total := floatVal(m["useFlow"])
		if total == 0 {
			total = down + up
		}
		out = append(out, domain.WifiOnlineDevice{
			IP:        strVal(m["ip"]),
			MAC:       strVal(m["mac"]),
			LoginTime: formatTimestamp(m["loginTime"], "2006-01-02 15:04"),
			UsedMB:    total,
			SessionID: strVal(m["sessionId"]),
		})
	}
	return out
}

// ParseBoundDevices parses bound MAC list (supports both Dr.COM 2D array rows and JSON object rows).
func ParseBoundDevices(raw string) []domain.WifiBoundDevice {
	rawItems := extractRawRowItems(raw)
	out := make([]domain.WifiBoundDevice, 0, len(rawItems))
	for _, item := range rawItems {
		switch row := item.(type) {
		case []any:
			// Dr.COM format: ["onlineFlag", "mac", "terminalInfo", "lastLoginTime", "lastLoginIP", "isDumb", "terminalName"]
			if len(row) < 2 {
				continue
			}
			mac := formatMACAddress(strVal(row[1]))
			if mac == "" {
				continue
			}
			termInfo := ""
			if len(row) > 2 {
				termInfo = strVal(row[2])
			}
			lastTime := ""
			if len(row) > 3 {
				lastTime = strVal(row[3])
			}
			termName := ""
			if len(row) > 6 {
				termName = strVal(row[6])
			}
			name := termName
			if name == "" {
				name = termInfo
			}
			parts := make([]string, 0, 3)
			if strVal(row[0]) == "1" {
				parts = append(parts, "在线")
			}
			if termInfo != "" && termInfo != name {
				parts = append(parts, termInfo)
			}
			if lastTime != "" {
				parts = append(parts, "最近登录 "+lastTime)
			}
			out = append(out, domain.WifiBoundDevice{
				MAC:    mac,
				Name:   name,
				Vendor: strings.Join(parts, " · "),
			})
		case map[string]any:
			mac := formatMACAddress(firstStr(row, "mac", "fldmac"))
			if mac == "" {
				continue
			}
			name := firstStr(row, "name", "fldterminalname", "terminalName", "terminalInfo")
			out = append(out, domain.WifiBoundDevice{
				MAC:    mac,
				Name:   name,
				Vendor: strVal(row["vendor"]),
			})
		}
	}
	return out
}

// ParseMonthlyBills parses monthly campus network bill rows (supports both Dr.COM 2D array rows and object rows).
func ParseMonthlyBills(raw string) []domain.WifiMonthlyBill {
	rawItems := extractRawRowItems(raw)
	out := make([]domain.WifiMonthlyBill, 0, len(rawItems))
	for _, item := range rawItems {
		switch row := item.(type) {
		case []any:
			// Dr.COM format: [startMs, endMs, package, baseFee, usageFee, durationMin, usedFlowMB, billTimeMs]
			if len(row) < 7 {
				continue
			}
			startDate := formatTimestamp(row[0], "2006-01-02")
			endDate := formatTimestamp(row[1], "2006-01-02")
			month := ""
			if len(startDate) >= 7 {
				month = startDate[:7]
			} else if len(row) > 7 {
				month = formatTimestamp(row[7], "2006-01")
			}
			amount := round2(floatVal(row[3]) + floatVal(row[4]))
			out = append(out, domain.WifiMonthlyBill{
				Month:     month,
				Amount:    amount,
				UsedMB:    floatVal(row[6]),
				StartDate: startDate,
				EndDate:   endDate,
			})
		case map[string]any:
			out = append(out, domain.WifiMonthlyBill{
				Month:     firstStr(row, "month", "billMonth", "createTime"),
				Amount:    firstFloat(row, "payMoney", "money", "amount"),
				UsedMB:    firstFloat(row, "useFlow", "flow"),
				StartDate: strVal(row["startDate"]),
				EndDate:   strVal(row["endDate"]),
			})
		}
	}
	return out
}

// ParsePayments parses recharge payment records (supports both Dr.COM 2D array rows and object rows).
func ParsePayments(raw string) []domain.WifiPaymentRecord {
	rawItems := extractRawRowItems(raw)
	out := make([]domain.WifiPaymentRecord, 0, len(rawItems))
	for _, item := range rawItems {
		switch row := item.(type) {
		case []any:
			// Dr.COM format: [payTimeMs, amount, payType, terminal, remark]
			if len(row) < 3 {
				continue
			}
			date := formatTimestamp(row[0], "2006-01-02 15:04")
			method := strVal(row[2])
			terminal := ""
			if len(row) > 3 {
				terminal = strVal(row[3])
			}
			remark := ""
			if len(row) > 4 {
				remark = strVal(row[4])
			}
			if remark == "" && terminal != "" {
				remark = terminal
			}
			out = append(out, domain.WifiPaymentRecord{
				Date:   date,
				Amount: floatVal(row[1]),
				Method: method,
				Remark: remark,
			})
		case map[string]any:
			out = append(out, domain.WifiPaymentRecord{
				Date:   firstStr(row, "payTime", "createTime", "date"),
				Amount: firstFloat(row, "payMoney", "money", "amount"),
				Method: firstStr(row, "payType", "method", "channel"),
				Remark: firstStr(row, "remark", "note"),
			})
		}
	}
	return out
}

func extractRawRowItems(raw string) []any {
	var decoded any
	if err := json.Unmarshal([]byte(raw), &decoded); err != nil {
		return nil
	}
	switch x := decoded.(type) {
	case []any:
		return x
	case map[string]any:
		for _, k := range []string{"rows", "list", "data"} {
			if a, ok := x[k].([]any); ok {
				return a
			}
		}
	}
	return nil
}

func extractRows(raw string) []map[string]any {
	arr := extractRawRowItems(raw)
	out := make([]map[string]any, 0, len(arr))
	for _, item := range arr {
		if m, ok := item.(map[string]any); ok {
			out = append(out, m)
		}
	}
	return out
}

func formatMACAddress(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	clean := strings.ToUpper(macCleanRe.ReplaceAllString(s, ""))
	if len(clean) == 12 {
		return fmt.Sprintf("%s-%s-%s-%s-%s-%s", clean[0:2], clean[2:4], clean[4:6], clean[6:8], clean[8:10], clean[10:12])
	}
	return s
}

func formatTimestamp(v any, layout string) string {
	s := strVal(v)
	if s == "" {
		return ""
	}
	if ms, err := strconv.ParseInt(s, 10, 64); err == nil && ms > 1_000_000_000 {
		loc := beijingLocation()
		if ms > 1_000_000_000_000 {
			return time.UnixMilli(ms).In(loc).Format(layout)
		}
		return time.Unix(ms, 0).In(loc).Format(layout)
	}
	return s
}

func extractCSRFToken(htmlStr string) string {
	if m := csrfTokenRe.FindStringSubmatch(htmlStr); len(m) == 2 {
		return m[1]
	}
	return ""
}

func strVal(v any) string {
	if v == nil {
		return ""
	}
	switch x := v.(type) {
	case string:
		return strings.TrimSpace(x)
	case float64:
		if x == float64(int64(x)) {
			return strconv.FormatInt(int64(x), 10)
		}
		return strconv.FormatFloat(x, 'f', -1, 64)
	case bool:
		if x {
			return "true"
		}
		return "false"
	default:
		return strings.TrimSpace(fmt.Sprint(x))
	}
}

func boolVal(v any) (bool, bool) {
	switch x := v.(type) {
	case bool:
		return x, true
	case float64:
		if x == 1 {
			return true, true
		}
		if x == 0 {
			return false, true
		}
	case string:
		switch strings.ToLower(strings.TrimSpace(x)) {
		case "true", "1", "yes", "ok":
			return true, true
		case "false", "0", "no":
			return false, true
		}
	}
	return false, false
}

func floatPtrVal(v any) *float64 {
	s := strVal(v)
	if s == "" {
		return nil
	}
	f, err := strconv.ParseFloat(s, 64)
	if err != nil {
		return nil
	}
	return &f
}

func floatVal(v any) float64 {
	if p := floatPtrVal(v); p != nil {
		return *p
	}
	return 0
}

func firstStr(m map[string]any, keys ...string) string {
	for _, k := range keys {
		if s := strVal(m[k]); s != "" {
			return s
		}
	}
	return ""
}

func firstFloat(m map[string]any, keys ...string) float64 {
	for _, k := range keys {
		if p := floatPtrVal(m[k]); p != nil {
			return *p
		}
	}
	return 0
}
