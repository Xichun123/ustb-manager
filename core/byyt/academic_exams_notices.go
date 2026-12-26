package byyt

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"ustb-manager/core/domain"
)

// GetProfile queries student profile and user roles.
func (c *Client) GetProfile(ctx context.Context) (*domain.UserProfile, error) {
	studentRaw, err := c.doJSON(ctx, requestOptions{
		method:        http.MethodPost,
		path:          "/UserManager/queryxsxx",
		retryAttempts: 2,
	})
	if err != nil {
		return nil, err
	}
	student := unwrapStudentRecord(studentRaw)
	studentID := firstNonEmpty(asString(student["XH"]), asString(student["ID"]))
	if studentID == "" {
		return nil, &domain.UpstreamError{StatusCode: 200, Message: "教务系统未返回有效学号信息"}
	}

	userRaw, userErr := c.doJSON(ctx, requestOptions{
		method:        http.MethodPost,
		path:          "/user/me",
		allowEmpty:    true,
		retryAttempts: 1,
	})
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	if errors.Is(userErr, domain.ErrSessionExpired) {
		return nil, userErr
	}
	user := asMap(userRaw)

	roles := make([]domain.UserRole, 0)
	if user != nil {
		for _, item := range asSlice(user["role"]) {
			rm := asMap(item)
			if rm == nil {
				continue
			}
			code := asString(rm["jsdm"])
			if code == "" {
				continue
			}
			roles = append(roles, domain.UserRole{
				Code:   code,
				Name:   asString(rm["jsmc"]),
				NameEN: asString(rm["jsmc_en"]),
			})
		}
	}

	return &domain.UserProfile{
		StudentID:    studentID,
		Name:         firstNonEmpty(asString(student["XM"]), asString(user["xm"])),
		NameEN:       firstNonEmpty(asString(student["XM_EN"]), asString(user["xm_en"])),
		College:      firstNonEmpty(asString(student["YXMC"]), asString(user["bmmc"])),
		CollegeEN:    firstNonEmpty(asString(student["YXMC_EN"]), asString(user["bmmc_en"])),
		Major:        asString(student["ZYMC"]),
		MajorEN:      asString(student["ZYMC_EN"]),
		ClassName:    asString(student["BJMC"]),
		ClassNameEN:  asString(student["BJMC_EN"]),
		Grade:        asString(student["NJMC"]),
		TrainingType: firstNonEmpty(asString(student["PYLX"]), asString(user["pylx"])),
		Roles:        roles,
	}, nil
}

func unwrapStudentRecord(raw any) map[string]any {
	m := asMap(raw)
	if m == nil {
		return map[string]any{}
	}
	if contentMap := asMap(m["content"]); contentMap != nil {
		return contentMap
	}
	if contentArr := asSlice(m["content"]); len(contentArr) > 0 {
		if first := asMap(contentArr[0]); first != nil {
			return first
		}
	}
	return m
}

// GetExams returns scheduled exams for the given term.
func (c *Client) GetExams(ctx context.Context, year, semester string) ([]domain.ExamItem, error) {
	form := url.Values{
		"ppylx":    {"1"},
		"pxn":      {year},
		"pxq":      {semester},
		"pkssjdm":  {""},
		"pkkyx":    {""},
		"pageNum":  {"1"},
		"pageSize": {"100"},
	}
	raw, err := c.doJSON(ctx, requestOptions{
		method:        http.MethodPost,
		path:          "/kscxtj/queryXsksByxhList",
		form:          form,
		retryAttempts: 2,
	})
	if err != nil {
		return nil, err
	}
	var listRaw []any
	if m := asMap(raw); m != nil {
		listRaw = asSlice(m["list"])
	} else {
		listRaw = asSlice(raw)
	}
	if listRaw == nil {
		return nil, &domain.UpstreamError{StatusCode: 200, Message: "教务系统未返回考试列表"}
	}
	out := make([]domain.ExamItem, 0, len(listRaw))
	for _, item := range listRaw {
		em := asMap(item)
		if em == nil {
			continue
		}
		ey := asString(em["XN"])
		es := asString(em["XQ"])
		term := ""
		if ey != "" && es != "" {
			term = ey + "-" + es
		}
		out = append(out, domain.ExamItem{
			ID:          firstNonEmpty(asString(em["ROW_ID"]), asString(em["KSHKID"]), asString(em["KSBH"])),
			Term:        term,
			CourseCode:  asString(em["KCDM"]),
			CourseName:  asString(em["KCMC"]),
			ExamType:    asString(em["KSSJDMC"]),
			Date:        asString(em["KSRQ"]),
			DateDisplay: asString(em["KSRQ2"]),
			Time:        asString(em["KSJTSJ"]),
			Week:        asIntPtr(em["DJZ"]),
			Weekday:     asIntPtr(em["XQJ"]),
			WeekdayName: asString(em["XQJMC"]),
			StartPeriod: asIntPtr(em["KSJC"]),
			EndPeriod:   asIntPtr(em["JSJC"]),
			Building:    asString(em["JXLMC"]),
			Room:        firstNonEmpty(asString(em["CDMC"]), asString(em["JXCDMC"])),
			SeatNumber:  asString(em["ZWH"]),
			College:     asString(em["KKYXMC"]),
			Remark:      asString(em["JKJSBZ"]),
		})
	}
	return out, nil
}

// GetNotices returns paginated academic notices converted to plain text (never keeping raw HTML copies).
func (c *Client) GetNotices(ctx context.Context, page, pageSize int) (*domain.NoticePage, error) {
	if page < 1 {
		page = 1
	}
	if pageSize < 1 {
		pageSize = 20
	}
	if pageSize > maxNoticePageSize {
		pageSize = maxNoticePageSize
	}
	form := url.Values{
		"pageNum":  {strconv.Itoa(page)},
		"pageSize": {strconv.Itoa(pageSize)},
	}
	raw, err := c.doJSON(ctx, requestOptions{
		method:        http.MethodPost,
		path:          "/component/queryTongZhiGongGaoPage",
		form:          form,
		retryAttempts: 2,
	})
	if err != nil {
		return nil, err
	}
	m := asMap(raw)
	if m == nil {
		return nil, &domain.UpstreamError{StatusCode: 200, Message: "教务系统未返回通知列表"}
	}
	rawList, hasList := m["list"]
	if !hasList || (rawList != nil && asSlice(rawList) == nil) {
		return nil, &domain.UpstreamError{StatusCode: 200, Message: "教务系统通知列表格式异常"}
	}
	rows := asSlice(m["list"])
	items := make([]domain.NoticeItem, 0, len(rows))
	for _, row := range rows {
		nm := asMap(row)
		if nm == nil {
			continue
		}
		items = append(items, domain.NoticeItem{
			ID:            asString(nm["id"]),
			Title:         asString(nm["bt"]),
			Sender:        asString(nm["fsr"]),
			SentAt:        asString(nm["fssj"]),
			Content:       stripHTMLToPlainText(asString(nm["nr"])),
			IsRead:        asString(nm["sfck"]) == "1",
			IsPinned:      asString(nm["sfzd"]) == "1",
			HasAttachment: asString(nm["fj"]) != "",
			ExternalURL:   sanitizeExternalURL(firstNonEmpty(asString(nm["wburl"]), asString(nm["url"]))),
		})
	}
	total := len(items)
	if t := asIntPtr(m["total"]); t != nil {
		total = *t
	}
	return &domain.NoticePage{
		Items:    items,
		Page:     page,
		PageSize: pageSize,
		Total:    total,
	}, nil
}

func sanitizeExternalURL(raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return ""
	}
	u, err := url.Parse(raw)
	if err != nil {
		return ""
	}
	if u.Scheme == "" {
		// Relative school notice paths remain valid.
		if strings.HasPrefix(raw, "/") && !strings.HasPrefix(raw, "//") {
			return raw
		}
		return ""
	}
	switch strings.ToLower(u.Scheme) {
	case "http", "https":
		return raw
	default:
		return ""
	}
}
