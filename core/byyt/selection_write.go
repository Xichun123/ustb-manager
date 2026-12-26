package byyt

import (
	"context"
	"net/http"
	"strings"

	"ustb-manager/core/domain"
)

// PreflightCourse executes mandatory /Xsxk/cxmtctPd conflict preflight check (never auto-retried).
// Strict return code semantics: "1" = clear, "-9" = conflict, "-1" = blocked.
func (c *Client) PreflightCourse(ctx context.Context, term *domain.SelectionTermInfo, methodCode, actionID string) (*domain.PreflightResult, error) {
	if actionID == "" {
		return nil, domain.ErrInvalidInput
	}
	if term == nil {
		var err error
		term, err = c.GetSelectionTerm(ctx)
		if err != nil {
			return nil, err
		}
	}
	raw, err := c.doJSON(ctx, requestOptions{
		method:        http.MethodPost,
		path:          "/Xsxk/cxmtctPd",
		form:          buildSelectionBaseForm(term, methodCode, map[string]string{"p_id": actionID}),
		retryAttempts: 1, // strictly no auto-retry
	})
	if err != nil {
		return nil, err
	}
	return parsePreflight(raw), nil
}

func parsePreflight(raw any) *domain.PreflightResult {
	m := asMap(raw)
	if m == nil {
		return &domain.PreflightResult{Code: "", Status: "unknown", Allowed: false, Message: "预检返回格式异常，已拦截写操作"}
	}
	if content := asMap(m["content"]); content != nil {
		m = content
	}
	code := firstNonEmpty(asString(m["jg"]), asString(m["code"]))
	msg := firstNonEmpty(asString(m["message"]), asString(m["msg"]))
	switch code {
	case "1":
		if msg == "" {
			msg = "无时间冲突，可继续操作"
		}
		return &domain.PreflightResult{Code: "1", Status: "clear", Allowed: true, Message: msg}
	case "-9":
		if msg == "" {
			msg = "与已选课程存在时间冲突"
		}
		return &domain.PreflightResult{Code: "-9", Status: "conflict", Allowed: false, Message: msg}
	case "-1":
		if msg == "" {
			msg = "当前课程禁止选课操作"
		}
		return &domain.PreflightResult{Code: "-1", Status: "blocked", Allowed: false, Message: msg}
	default:
		if msg == "" {
			msg = "预检未通过，已停止操作"
		}
		return &domain.PreflightResult{Code: code, Status: "unknown", Allowed: false, Message: msg}
	}
}

// SelectCourse performs mandatory preflight check then submits a direct course selection (strictly no auto-retry).
func (c *Client) SelectCourse(ctx context.Context, term *domain.SelectionTermInfo, methodCode, actionID string) (*domain.SelectionActionResult, error) {
	if actionID == "" {
		return nil, domain.ErrInvalidInput
	}
	unlock, err := c.acquireSelectionWrite(ctx)
	if err != nil {
		return nil, err
	}
	defer unlock()

	if term == nil {
		term, err = c.GetSelectionTerm(ctx)
		if err != nil {
			return nil, err
		}
	}
	pf, err := c.PreflightCourse(ctx, term, methodCode, actionID)
	if err != nil {
		return nil, err
	}
	if !pf.Allowed || pf.Code != "1" {
		return &domain.SelectionActionResult{
			Success:     false,
			Message:     pf.Message,
			FailureType: pf.Status,
			Preflight:   pf,
		}, nil
	}

	defer c.bumpSelectionRevision()
	raw, err := c.doJSON(ctx, requestOptions{
		method: http.MethodPost,
		path:   "/Xsxk/addGouwuche",
		form: buildSelectionBaseForm(term, methodCode, map[string]string{
			"p_id":    actionID,
			"p_xktjz": "rwtjzyx",
		}),
		exclusive:     true,
		retryAttempts: 1, // write operation: strictly no auto-retry
	})
	if err != nil {
		return nil, err
	}
	return c.parseWriteResult(raw, pf, "选课成功"), nil
}

// AddToCart performs mandatory preflight check then adds a course to the selection cart (strictly no auto-retry).
func (c *Client) AddToCart(ctx context.Context, term *domain.SelectionTermInfo, methodCode, actionID string) (*domain.SelectionActionResult, error) {
	if actionID == "" {
		return nil, domain.ErrInvalidInput
	}
	unlock, err := c.acquireSelectionWrite(ctx)
	if err != nil {
		return nil, err
	}
	defer unlock()

	if term == nil {
		term, err = c.GetSelectionTerm(ctx)
		if err != nil {
			return nil, err
		}
	}
	pf, err := c.PreflightCourse(ctx, term, methodCode, actionID)
	if err != nil {
		return nil, err
	}
	if !pf.Allowed || pf.Code != "1" {
		return &domain.SelectionActionResult{
			Success:     false,
			Message:     pf.Message,
			FailureType: pf.Status,
			Preflight:   pf,
		}, nil
	}

	defer c.bumpSelectionRevision()
	raw, err := c.doJSON(ctx, requestOptions{
		method: http.MethodPost,
		path:   "/Xsxk/addGouwuche",
		form: buildSelectionBaseForm(term, methodCode, map[string]string{
			"p_id":    actionID,
			"p_xktjz": "rwtjzgwc",
		}),
		exclusive:     true,
		retryAttempts: 1, // write operation: strictly no auto-retry
	})
	if err != nil {
		return nil, err
	}
	return c.parseWriteResult(raw, pf, "已加入选课购物车"), nil
}

// DropCourse drops a selected course (strictly no auto-retry).
func (c *Client) DropCourse(ctx context.Context, term *domain.SelectionTermInfo, methodCode, actionID string) (*domain.SelectionActionResult, error) {
	if actionID == "" {
		return nil, domain.ErrInvalidInput
	}
	unlock, err := c.acquireSelectionWrite(ctx)
	if err != nil {
		return nil, err
	}
	defer unlock()

	if term == nil {
		term, err = c.GetSelectionTerm(ctx)
		if err != nil {
			return nil, err
		}
	}
	defer c.bumpSelectionRevision()
	raw, err := c.doJSON(ctx, requestOptions{
		method: http.MethodPost,
		path:   "/Xsxk/tuike",
		form: buildSelectionBaseForm(term, methodCode, map[string]string{
			"p_id": actionID,
		}),
		exclusive:     true,
		retryAttempts: 1, // write operation: strictly no auto-retry
	})
	if err != nil {
		return nil, err
	}
	return c.parseWriteResult(raw, nil, "退课成功"), nil
}

// RemoveFromCart removes course IDs from the cart (strictly no auto-retry).
func (c *Client) RemoveFromCart(ctx context.Context, term *domain.SelectionTermInfo, methodCode string, actionIDs []string) (*domain.SelectionActionResult, error) {
	if len(actionIDs) == 0 {
		return nil, domain.ErrInvalidInput
	}
	unlock, err := c.acquireSelectionWrite(ctx)
	if err != nil {
		return nil, err
	}
	defer unlock()

	if term == nil {
		term, err = c.GetSelectionTerm(ctx)
		if err != nil {
			return nil, err
		}
	}
	form := buildSelectionBaseForm(term, methodCode, nil)
	for _, id := range actionIDs {
		form.Add("p_ids[]", id)
	}
	defer c.bumpSelectionRevision()
	raw, err := c.doJSON(ctx, requestOptions{
		method:        http.MethodPost,
		path:          "/Xsxk/delGouwuche",
		form:          form,
		exclusive:     true,
		retryAttempts: 1, // write operation: strictly no auto-retry
	})
	if err != nil {
		return nil, err
	}
	return c.parseWriteResult(raw, nil, "已从购物车移除"), nil
}

// SubmitCart enforces mandatory per-course /Xsxk/cxmtctPd preflight checks on the live cart
// before submitting all cart courses (strictly no auto-retry).
func (c *Client) SubmitCart(ctx context.Context, term *domain.SelectionTermInfo, methodCode string) (*domain.SelectionActionResult, error) {
	unlock, err := c.acquireSelectionWrite(ctx)
	if err != nil {
		return nil, err
	}
	defer unlock()

	if term == nil {
		term, err = c.GetSelectionTerm(ctx)
		if err != nil {
			return nil, err
		}
	}
	cart, err := c.QueryCart(ctx, term, methodCode)
	if err != nil {
		return nil, err
	}
	if len(cart.Items) == 0 {
		return &domain.SelectionActionResult{
			Success:     false,
			Message:     "购物车为空，无可提交课程",
			FailureType: "empty_cart",
		}, nil
	}

	var lastPreflight *domain.PreflightResult
	for _, item := range cart.Items {
		if strings.TrimSpace(item.ActionID) == "" {
			return &domain.SelectionActionResult{
				Success:     false,
				Message:     "购物车中存在缺少选课标识的课程，已中止提交",
				FailureType: "invalid_cart",
			}, nil
		}
		pf, pfErr := c.PreflightCourse(ctx, term, methodCode, item.ActionID)
		if pfErr != nil {
			return nil, pfErr
		}
		if !pf.Allowed || pf.Code != "1" {
			msg := pf.Message
			if item.CourseName != "" {
				msg = item.CourseName + "：" + msg
			}
			return &domain.SelectionActionResult{
				Success:     false,
				Message:     msg,
				FailureType: pf.Status,
				Preflight:   pf,
			}, nil
		}
		lastPreflight = pf
	}

	defer c.bumpSelectionRevision()
	raw, err := c.doJSON(ctx, requestOptions{
		method: http.MethodPost,
		path:   "/Xsxk/addXuanke",
		form: buildSelectionBaseForm(term, methodCode, map[string]string{
			"p_xktjz": "gwctjzyx",
		}),
		exclusive:     true,
		retryAttempts: 1, // write operation: strictly no auto-retry
	})
	if err != nil {
		return nil, err
	}
	return c.parseWriteResult(raw, lastPreflight, "已提交购物车"), nil
}

func (c *Client) parseWriteResult(raw any, pf *domain.PreflightResult, defaultOKMsg string) *domain.SelectionActionResult {
	m := asMap(raw)
	if content := asMap(m["content"]); content != nil {
		m = content
	}
	jg := asString(m["jg"])
	msg := firstNonEmpty(asString(m["message"]), asString(m["msg"]))
	if jg == "1" {
		if msg == "" {
			msg = defaultOKMsg
		}
		return &domain.SelectionActionResult{Success: true, Message: msg, Preflight: pf}
	}
	if msg == "" {
		msg = "操作未成功"
	}
	return &domain.SelectionActionResult{
		Success:     false,
		Message:     msg,
		FailureType: classifySelectionFailure(msg),
		Preflight:   pf,
	}
}

func classifySelectionFailure(msg string) string {
	switch {
	case strings.Contains(msg, "冲突"):
		return "conflict"
	case strings.Contains(msg, "已满") || strings.Contains(msg, "无余量") || strings.Contains(msg, "没有余量"):
		return "full"
	case strings.Contains(msg, "未开放") || strings.Contains(msg, "未开始") || strings.Contains(msg, "不在选课时间") || strings.Contains(msg, "暂停选课"):
		return "not_open"
	case strings.Contains(msg, "不面向") || strings.Contains(msg, "不符合") || strings.Contains(msg, "无选课权限") || strings.Contains(msg, "不允许"):
		return "not_eligible"
	case strings.Contains(msg, "已经选择") || strings.Contains(msg, "已经选过") || strings.Contains(msg, "已选") || strings.Contains(msg, "重复选课"):
		return "already_selected"
	default:
		return "unknown"
	}
}
